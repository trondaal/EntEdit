import React from "react";
import { Alert, Button, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { loadErrorReason } from "../utils/loadError";

interface LoadErrorProps {
  error: unknown;
  onRetry: () => void;
  /** Said after the reason, e.g. that unsaved changes are kept */
  note?: string;
}

/**
 * Shown where data should have been when it could not be loaded, so that a failure is
 * never mistaken for an empty list or an entity without values.
 */
const LoadError: React.FC<LoadErrorProps> = ({ error, onRetry, note }) => {
  const { t } = useTranslation();
  const reason = loadErrorReason(error);
  const explained = reason !== "server" && reason !== "unknown";
  return (
    // Without the Alert's own icon and action columns, which leave no room for the text in
    // the class list, 150px at its narrowest
    <Alert severity="error" icon={false} sx={{ m: 1, "& .MuiAlert-message": { minWidth: 0 } }}>
      <Typography variant="body2">{t(`loadError.${reason}`)}</Typography>
      {note && <Typography variant="body2">{note}</Typography>}
      {/* What the server answered, when the reason above does not say enough */}
      {!explained && error instanceof Error && (
        <Typography variant="caption" component="div" sx={{ mt: 0.5, overflowWrap: "anywhere" }}>
          {error.message.slice(0, 300)}
        </Typography>
      )}
      <Button color="inherit" size="small" variant="outlined" onClick={onRetry} sx={{ mt: 1 }}>
        {t("loadError.retry")}
      </Button>
    </Alert>
  );
};

export default LoadError;
