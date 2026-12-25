import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Box,
  TextField,
  Typography,
  Alert,
  CircularProgress,
  IconButton,
} from "@mui/material";
import { Close, UploadFile } from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import { useSnackbar } from "notistack";
import { useQueryClient } from "@tanstack/react-query";
import type { SparqlEndpointConfig } from "../types/sparql";
import { SparqlClient, SparqlError } from "../utils/sparqlClient";
import { dataGraphOf } from "../utils/dataGraph";

const ACCEPTED_EXTENSIONS = [".ttl", ".ttls", ".nt", ".rdf"] as const;

const contentTypeFor = (filename: string): string | null => {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".ttl")) return "text/turtle";
  // Turtle-star: exports with value order from earlier versions of EntEdit, or from
  // GraphDB 10 and 11. GraphDB 12 no longer writes the format but still reads it
  if (lower.endsWith(".ttls")) return "application/x-turtlestar";
  if (lower.endsWith(".nt")) return "application/n-triples";
  if (lower.endsWith(".rdf")) return "application/rdf+xml";
  return null;
};

interface ImportDialogProps {
  open: boolean;
  onClose: () => void;
  config: SparqlEndpointConfig;
}

const ImportDialog: React.FC<ImportDialogProps> = ({
  open,
  onClose,
  config,
}) => {
  const { t } = useTranslation();
  const { enqueueSnackbar } = useSnackbar();
  const queryClient = useQueryClient();

  const [file, setFile] = useState<File | null>(null);
  const defaultGraph = dataGraphOf(config);
  const [graphUri, setGraphUri] = useState<string>(defaultGraph);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  /* eslint-disable react-hooks/set-state-in-effect -- reset form fields when the dialog opens */
  useEffect(() => {
    if (open) {
      setFile(null);
      setGraphUri(defaultGraph);
      setError(null);
      setImporting(false);
    }
  }, [open, defaultGraph]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0] ?? null;
    setFile(selected);
    setError(null);
  };

  const handleImport = useCallback(async () => {
    if (!file) return;
    const ctype = contentTypeFor(file.name);
    if (!ctype) {
      setError(t("dialogs.import.errors.unknownFormat"));
      return;
    }

    setImporting(true);
    setError(null);
    try {
      const client = new SparqlClient(config);
      await client.import(file, ctype, graphUri);
      // Everything, the schema included: the file can hold vocabulary, such as labels
      void queryClient.invalidateQueries();
      enqueueSnackbar(
        t("dialogs.import.success", { filename: file.name }),
        { variant: "success", autoHideDuration: 4000 },
      );
      onClose();
    } catch (err) {
      const message =
        err instanceof SparqlError
          ? err.message
          : (err as Error).message ?? "Unknown error";
      setError(message);
    } finally {
      setImporting(false);
    }
  }, [file, graphUri, config, queryClient, enqueueSnackbar, onClose, t]);

  return (
    <Dialog
      open={open}
      onClose={() => !importing && onClose()}
      maxWidth="sm"
      fullWidth
      aria-labelledby="import-dialog-title"
    >
      <DialogTitle
        id="import-dialog-title"
        sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}
      >
        {t("dialogs.import.title")}
        <IconButton
          aria-label={t("buttons.close")}
          onClick={onClose}
          disabled={importing}
          size="small"
        >
          <Close />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            {t("dialogs.import.description")}
          </Typography>

          <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_EXTENSIONS.join(",")}
              onChange={handleFileChange}
              style={{ display: "none" }}
            />
            <Button
              variant="outlined"
              startIcon={<UploadFile />}
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
              sx={{ flexShrink: 0 }}
            >
              {t("dialogs.import.chooseFile")}
            </Button>
            {file && (
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {file.name} ({Math.round(file.size / 1024)} KB)
              </Typography>
            )}
          </Box>

          <TextField
            label={t("dialogs.import.graphUriLabel")}
            value={graphUri}
            onChange={(e) => setGraphUri(e.target.value)}
            placeholder={defaultGraph}
            helperText={t("dialogs.import.graphUriHelper")}
            disabled={importing}
            fullWidth
          />

          {error && <Alert severity="error">{error}</Alert>}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={importing}>
          {t("buttons.cancel")}
        </Button>
        <Button
          variant="contained"
          onClick={handleImport}
          disabled={!file || importing}
          startIcon={importing ? <CircularProgress size={16} /> : undefined}
        >
          {importing ? t("dialogs.import.importing") : t("dialogs.import.importButton")}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default React.memo(ImportDialog);
