const mongoose = require("mongoose");
const connectCRMDatabase = require("../../config/crmDatabase");

const deletedBySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, default: null },
    userName: { type: String, default: "" },
    userRole: { type: String, default: "" },
  },
  { _id: false }
);

const snapshotSchema = new mongoose.Schema({
  // all = delete everything, selected = chosen leads, one = a single lead, earlier = grouped before snapshots existed
  kind: { type: String, enum: ["all", "selected", "one", "earlier"], required: true },
  leadCount: { type: Number, default: 0 },
  remainingCount: { type: Number, default: 0 },
  deletedBy: { type: deletedBySchema, default: () => ({}) },
  createdAt: { type: Date, default: Date.now },
});

snapshotSchema.index({ createdAt: -1 });

const getLeadDeletionSnapshotModel = async () => {
  const crmDB = await connectCRMDatabase();
  return crmDB.model("LeadDeletionSnapshot", snapshotSchema);
};

module.exports = getLeadDeletionSnapshotModel;
module.exports.getLeadDeletionSnapshotModel = getLeadDeletionSnapshotModel;
