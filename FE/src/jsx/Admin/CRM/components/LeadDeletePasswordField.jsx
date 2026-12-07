import { TextField } from "@mui/material";

const LeadDeletePasswordField = ({ value, onChange, disabled = false }) => (
    <TextField
        margin="dense"
        fullWidth
        type="password"
        label="Your password"
        name="delete-lead-confirm"
        autoComplete="new-password"
        inputProps={{ autoComplete: "new-password", "data-1p-ignore": "true", "data-lpignore": "true" }}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        helperText="Required to delete the lead. Enter the password for the account you are logged in with."
        sx={{ mt: 1 }}
    />
);

export default LeadDeletePasswordField;
