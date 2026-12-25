import React from "react";
import { Alert, AlertTitle, Box, Button, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";

const TabError: React.FC<{ error: Error; onRetry: () => void }> = ({ error, onRetry }) => {
  const { t } = useTranslation();
  return (
    <Alert severity="error" sx={{ mt: 2 }}>
      <AlertTitle>{t("tabError.title")}</AlertTitle>
      {t("tabError.message")}
      <Typography variant="caption" component="div" sx={{ mt: 1, overflowWrap: "anywhere" }}>
        {error.message.slice(0, 300)}
      </Typography>
      <Box sx={{ display: "flex", gap: 1, mt: 1 }}>
        <Button color="inherit" size="small" variant="outlined" onClick={onRetry}>
          {t("loadError.retry")}
        </Button>
        {/* A part of the app that failed to download is only asked for again after a reload */}
        <Button color="inherit" size="small" onClick={() => window.location.reload()}>
          {t("tabError.reload")}
        </Button>
      </Box>
    </Alert>
  );
};

interface TabErrorBoundaryProps {
  children: React.ReactNode;
  /** The tab's content is gone, and with it any unsaved edits */
  onError?: () => void;
}

/**
 * Keeps an error while drawing one tab from blanking the whole app: the header, the
 * settings and the other tab go on working. A class, since React offers no hook for it.
 */
class TabErrorBoundary extends React.Component<TabErrorBoundaryProps, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch() {
    this.props.onError?.();
  }

  render() {
    return this.state.error ? (
      <TabError error={this.state.error} onRetry={() => this.setState({ error: null })} />
    ) : (
      this.props.children
    );
  }
}

export default TabErrorBoundary;
