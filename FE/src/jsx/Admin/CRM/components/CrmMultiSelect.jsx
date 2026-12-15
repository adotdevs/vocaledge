import React from "react";
import { Box, IconButton, Tooltip, Typography } from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import { useTheme } from "@mui/material/styles";
import Select from "react-select";

const asOption = (option) => {
    if (option && typeof option === "object") {
        return { value: String(option.value), label: option.label ?? String(option.value) };
    }
    return { value: String(option), label: String(option) };
};

const CrmMultiSelect = ({ label, options, value, onChange, placeholder, onRemoveOption }) => {
    const theme = useTheme();
    const primary = "#6d28d9";
    const selectOptions = (options || []).map(asOption);
    const known = new Set(selectOptions.map((option) => option.value));
    const extra = (value || [])
        .filter((item) => item && !known.has(String(item)))
        .map((item) => ({ value: String(item), label: String(item) }));
    const allOptions = [...extra, ...selectOptions];
    const selected = (value || [])
        .filter(Boolean)
        .map((item) => allOptions.find((option) => option.value === String(item)) || { value: String(item), label: String(item) });

    return (
        <Box>
            {label && (
                <Typography variant="caption" sx={{ display: "block", mb: 0.5, fontWeight: 700, color: "text.secondary" }}>
                    {label}
                </Typography>
            )}
            <Select
                isMulti
                closeMenuOnSelect={false}
                hideSelectedOptions={false}
                options={allOptions}
                value={selected}
                onChange={(next) => onChange((next || []).map((item) => item.value))}
                placeholder={placeholder}
                menuPortalTarget={typeof document !== "undefined" ? document.body : null}
                menuPosition="fixed"
                formatOptionLabel={(option, { context }) => {
                    if (context !== "menu" || !onRemoveOption) return option.label;
                    return (
                        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                            <span>{option.label}</span>
                            <Tooltip title="Remove this brand from all leads" placement="left">
                                <IconButton
                                    size="small"
                                    aria-label={`Remove brand ${option.label}`}
                                    onMouseDown={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                    }}
                                    onClick={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        onRemoveOption(option.value);
                                    }}
                                    sx={{
                                        color: "text.secondary",
                                        "&:hover": { color: "error.main", bgcolor: "rgba(211, 47, 47, 0.08)" },
                                    }}
                                >
                                    <DeleteOutlineIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        </Box>
                    );
                }}
                styles={{
                    control: (base, state) => ({
                        ...base,
                        minHeight: 40,
                        borderRadius: 10,
                        cursor: "pointer",
                        borderColor: state.isFocused ? primary : theme.palette.divider,
                        boxShadow: state.isFocused ? "0 0 0 3px rgba(109, 40, 217, 0.14)" : "none",
                        backgroundColor: theme.palette.background.paper,
                        "&:hover": { borderColor: primary },
                    }),
                    valueContainer: (base) => ({ ...base, padding: "2px 10px" }),
                    menu: (base) => ({
                        ...base,
                        borderRadius: 12,
                        overflow: "hidden",
                        backgroundColor: theme.palette.background.paper,
                        boxShadow: "0 16px 40px rgba(15, 23, 42, 0.16)",
                    }),
                    menuPortal: (base) => ({ ...base, zIndex: 1600 }),
                    menuList: (base) => ({ ...base, maxHeight: 240, padding: 6 }),
                    option: (base, state) => ({
                        ...base,
                        borderRadius: 8,
                        cursor: "pointer",
                        backgroundColor: state.isSelected
                            ? "rgba(109, 40, 217, 0.12)"
                            : state.isFocused
                            ? theme.palette.action.hover
                            : "transparent",
                        color: theme.palette.text.primary,
                        fontWeight: state.isSelected ? 700 : 500,
                    }),
                    multiValue: (base) => ({
                        ...base,
                        borderRadius: 999,
                        backgroundColor: "rgba(109, 40, 217, 0.12)",
                    }),
                    multiValueLabel: (base) => ({ ...base, color: primary, fontWeight: 700, paddingLeft: 8 }),
                    multiValueRemove: (base) => ({
                        ...base,
                        cursor: "pointer",
                        borderRadius: 999,
                        color: primary,
                        ":hover": { backgroundColor: primary, color: "#fff" },
                    }),
                    placeholder: (base) => ({ ...base, color: theme.palette.text.secondary, fontSize: 13 }),
                    input: (base) => ({ ...base, color: theme.palette.text.primary, cursor: "pointer" }),
                    indicatorSeparator: () => ({ display: "none" }),
                }}
            />
        </Box>
    );
};

export default CrmMultiSelect;
