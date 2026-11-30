const DEFAULT_ON = new Set(["canCommentOnLeads", "canChangeLeadStatus", "canUseDocuments"]);
const STREAM_LOG_TYPES = ["status_change", "assignment_change", "field_update", "created", "email_sent", "call_logged"];

const isOn = (value) => value === true || value === "true";
const isOff = (value) => value === false || value === "false";

const permissionBag = (user) => {
  if (!user) return null;
  if (user.role === "subadmin") return user.permissions || {};
  return user.adminPermissions || {};
};

const hasCrmPermission = (user, key) => {
  if (!user) return false;
  if (user.role === "superadmin") return true;
  if (user.role !== "admin" && user.role !== "subadmin" && user.role !== "manager") return false;

  if ((key === "canEditDocuments" || key === "canDeleteDocuments") && !hasCrmPermission(user, "canUseDocuments")) {
    return false;
  }
  const value = permissionBag(user)[key];
  if (isOn(value)) return true;
  if (isOff(value)) return false;
  return DEFAULT_ON.has(key);
};

const denyCrmPermission = (res, message) =>
  res.status(403).json({
    success: false,
    msg: message || "You do not have permission for this action",
  });

const canViewLeadSource = (user) => hasCrmPermission(user, "canViewLeadSource");
const canViewLeadBrand = (user) => hasCrmPermission(user, "canViewLeadBrand");
const canViewLeadId = (user) => hasCrmPermission(user, "canViewLeadId");

const withoutLeadSource = (lead, user) => {
  if (!lead || canViewLeadSource(user)) return lead;
  const copy = { ...lead };
  delete copy.source;
  return copy;
};

const withoutLeadBrand = (lead, user) => {
  if (!lead || canViewLeadBrand(user)) return lead;
  const copy = { ...lead };
  delete copy.Brand;
  return copy;
};

const presentLead = (lead, user) => withoutLeadBrand(withoutLeadSource(lead, user), user);

const redactSourceMention = (text, user) => {
  if (canViewLeadSource(user)) return text;
  return String(text || "")
    .replace(/;?\s*source:\s*'[^']*'/gi, "")
    .replace(/^;\s*/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
};

module.exports = {
  DEFAULT_ON,
  STREAM_LOG_TYPES,
  hasCrmPermission,
  denyCrmPermission,
  canViewLeadSource,
  canViewLeadBrand,
  canViewLeadId,
  withoutLeadSource,
  withoutLeadBrand,
  presentLead,
  redactSourceMention,
};
