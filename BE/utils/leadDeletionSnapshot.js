const getLeadModel = require("../crmDB/models/leadsModel");
const getLeadDeletionSnapshotModel = require("../crmDB/models/leadDeletionSnapshotModel");

const CLUSTER_GAP_MS = 3 * 60 * 1000;

const snapshotLabel = (kind) => {
  if (kind === "all") return "All leads deleted";
  if (kind === "one") return "1 lead deleted";
  if (kind === "earlier") return "Earlier deletion";
  return "Selected leads deleted";
};

const actorFromUser = (user) => {
  const userName = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();
  return {
    userId: user?._id || null,
    userName: userName || user?.email || "",
    userRole: user?.role || "",
  };
};

const createDeletionSnapshot = async ({ kind, leadCount, user }) => {
  const Snapshot = await getLeadDeletionSnapshotModel();
  return Snapshot.create({
    kind,
    leadCount,
    remainingCount: leadCount,
    deletedBy: actorFromUser(user),
  });
};

const setSnapshotLeadCount = async (snapshotId, leadCount) => {
  if (!snapshotId) return;
  const Snapshot = await getLeadDeletionSnapshotModel();
  const count = Math.max(0, Number(leadCount) || 0);
  if (count === 0) {
    await Snapshot.deleteOne({ _id: snapshotId });
    return;
  }
  await Snapshot.updateOne({ _id: snapshotId }, { $set: { leadCount: count, remainingCount: count } });
};

const backfillOrphanSnapshots = async () => {
  const Lead = await getLeadModel();
  const orphan = await Lead.findOne({ isDeleted: true, deletionSnapshotId: null }).select("_id").lean();
  if (!orphan) return;

  const Snapshot = await getLeadDeletionSnapshotModel();
  const groups = await Lead.aggregate([
    { $match: { isDeleted: true, deletionSnapshotId: null } },
    { $group: { _id: "$deletedAt", count: { $sum: 1 } } },
    { $sort: { _id: 1 } },
  ]);

  const clusters = [];
  for (const group of groups) {
    const at = group._id ? new Date(group._id).getTime() : null;
    const last = clusters[clusters.length - 1];
    const sameBatch = last && at != null && last.end != null && at >= last.end && at - last.end <= CLUSTER_GAP_MS;
    if (sameBatch) {
      last.end = at;
      last.count += group.count;
    } else {
      clusters.push({ start: at, end: at, count: group.count });
    }
  }

  for (const cluster of clusters) {
    const createdAt = cluster.start != null ? new Date(cluster.start) : new Date();
    const snap = await Snapshot.create({
      kind: "earlier",
      leadCount: cluster.count,
      remainingCount: cluster.count,
      deletedBy: actorFromUser(null),
      createdAt,
    });
    const range = cluster.start == null
      ? { deletedAt: null }
      : { deletedAt: { $gte: new Date(cluster.start), $lte: new Date(cluster.end) } };
    await Lead.updateMany(
      { isDeleted: true, deletionSnapshotId: null, ...range },
      { $set: { deletionSnapshotId: snap._id } }
    );
  }
};

const listOpenSnapshots = async () => {
  await backfillOrphanSnapshots();
  const Snapshot = await getLeadDeletionSnapshotModel();
  const Lead = await getLeadModel();
  const snaps = await Snapshot.find().sort({ createdAt: -1 }).lean();
  if (!snaps.length) return [];

  const counts = await Lead.aggregate([
    { $match: { isDeleted: true, deletionSnapshotId: { $in: snaps.map((snap) => snap._id) } } },
    { $group: { _id: "$deletionSnapshotId", count: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((row) => [String(row._id), row.count]));
  const updates = [];
  const open = [];

  for (const snap of snaps) {
    const remaining = countMap.get(String(snap._id)) || 0;
    if (remaining !== snap.remainingCount) {
      updates.push({
        updateOne: {
          filter: { _id: snap._id },
          update: { $set: { remainingCount: remaining } },
        },
      });
    }
    if (remaining > 0) {
      open.push({
        _id: snap._id,
        kind: snap.kind,
        label: snapshotLabel(snap.kind),
        leadCount: snap.leadCount,
        remainingCount: remaining,
        deletedAt: snap.createdAt,
        deletedBy: snap.deletedBy?.userName || "",
      });
    }
  }

  if (updates.length) await Snapshot.bulkWrite(updates);
  return open;
};

const restoreSnapshotLeads = async (snapshotId, onProgress) => {
  const Snapshot = await getLeadDeletionSnapshotModel();
  const snap = await Snapshot.findById(snapshotId);
  if (!snap) {
    const error = new Error("Snapshot not found");
    error.statusCode = 404;
    throw error;
  }

  const Lead = await getLeadModel();
  const query = { isDeleted: true, deletionSnapshotId: snap._id };
  const total = await Lead.countDocuments(query);
  const report = (payload) => {
    if (onProgress) onProgress(payload);
  };

  report({
    type: "start",
    total,
    restored: 0,
    percentage: 0,
    msg: total ? `Starting restore of ${total} leads...` : "No leads left in this snapshot",
  });

  const BATCH_SIZE = 2000;
  let restored = 0;
  while (restored < total) {
    const batch = await Lead.find(query).limit(BATCH_SIZE).select("_id").lean();
    if (!batch.length) break;
    const result = await Lead.updateMany(
      { _id: { $in: batch.map((lead) => lead._id) }, isDeleted: true },
      { $set: { isDeleted: false, deletedAt: null } }
    );
    restored += result.modifiedCount;
    const percentage = total ? Math.min(Math.round((restored / total) * 100), 100) : 100;
    report({
      type: "progress",
      total,
      restored,
      remaining: Math.max(0, total - restored),
      percentage,
      msg: `Restored ${restored} of ${total} leads...`,
    });
    if (result.modifiedCount === 0) break;
  }

  const remaining = await Lead.countDocuments(query);
  await Snapshot.updateOne({ _id: snap._id }, { $set: { remainingCount: remaining } });
  return { total, restored, remaining, label: snapshotLabel(snap.kind) };
};

module.exports = {
  createDeletionSnapshot,
  setSnapshotLeadCount,
  listOpenSnapshots,
  restoreSnapshotLeads,
};
