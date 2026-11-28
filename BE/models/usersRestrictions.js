const mongoose = require("mongoose");

const UserRestrictions = new mongoose.Schema({
    withdrawal2Fa: {
        type: Boolean,
        default: false

    },
    requireEmailVerification: {
        type: Boolean,
        default: true
    },
    walletEnabled: {
        type: Boolean,
        default: true
    },
    autoAssignNewLeads: {
        type: Boolean,
        default: true
    },
    crmLogin2FaEnabled: {
        type: Boolean,
        default: false
    },
    crmLogin2FaEmail: {
        type: String,
        default: "",
        trim: true
    },
    crmLogin2FaCode: {
        type: String,
        default: "",
        trim: true
    },
    smtpOverride: {
        enabled: { type: Boolean, default: false },
        host: { type: String, default: "", trim: true },
        port: { type: Number, default: 465 },
        secure: { type: Boolean, default: true },
        user: { type: String, default: "", trim: true },
        pass: { type: String, default: "" },
        fromName: { type: String, default: "", trim: true },
    },
    automationSkip: {
        fileNames: { type: [String], default: [] },
        countries: { type: [String], default: [] },
        brands: { type: [String], default: [] },
        sources: { type: [String], default: [] },
    },
    automationAllow: {
        fileNames: { type: [String], default: [] },
        countries: { type: [String], default: [] },
        brands: { type: [String], default: [] },
        sources: { type: [String], default: [] },
    },
}, { timestamps: true });

let UserRestriction = mongoose.model("UserRestriction", UserRestrictions);

module.exports = UserRestriction;
