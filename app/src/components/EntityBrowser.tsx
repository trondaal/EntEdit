import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import {
  Paper,
  Typography,
  List,
  ListItem,
  ListItemText,
  ListItemButton,
  CircularProgress,
  Box,
  TextField,
  Tooltip,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
} from "@mui/material";
import { Class, Description, Edit, Search, Tag } from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import { useVirtualizer } from "@tanstack/react-virtual";
import { formatCount, formatCountExact } from "../utils/formatCount";
import type { SparqlEndpointConfig } from "../types/sparql";
import {
  useRdfClasses,
  useRdfProperties,
  useRdfObjectProperties,
} from "../hooks/useSchemaQueries";
import {
  useInfiniteEntitiesByClass,
  useEntityCountByClass,
} from "../hooks/useEntityQueries";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import EntityEditor from "./EntityEditor";
import LoadError from "./LoadError";
import { formatLabel, formatEntityListLabel } from "../utils/labelUtils";
import { useLogging } from "../hooks/useLogging";
import type { CatalogingPreferences } from "../utils/catalogingStyle";

interface EntityBrowserProps {
  config: SparqlEndpointConfig;
  selectedLanguage: string;
  preferences: CatalogingPreferences;
  onEditingChange?: (isEditing: boolean) => void;
  onRegisterSave?: (handler: (() => Promise<string | null>) | null) => void;
  onRegisterDiscard?: (handler: (() => void) | null) => void;
}

const ITEM_HEIGHT = 42; // Approximate height of a single entity list item

const EntityBrowser: React.FC<EntityBrowserProps> = ({
  config,
  selectedLanguage,
  preferences,
  onEditingChange,
  onRegisterSave,
  onRegisterDiscard,
}) => {
  const { t, i18n } = useTranslation();
  const { logEvent, isRecording } = useLogging();
  const [selectedClass, setSelectedClass] = useState<string | null>(null);
  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);
  const [entityFilter, setEntityFilter] = useState<string>("");
  const [isEditorEditing, setIsEditorEditing] = useState(false);
  // Navigation the user asked for while the editor had unsaved changes; it
  // runs only after they confirm discarding those changes.
  const [pendingNavigation, setPendingNavigation] = useState<(() => void) | null>(null);
  // Debounce the filter text so SPARQL queries don't fire on every keystroke
  const debouncedFilter = useDebouncedValue(entityFilter, 300);

  // Ref for the scrollable container used by the virtualizer
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Reset filter when class changes
  useEffect(() => {
    setEntityFilter("");
    setSelectedEntity(null);
    setIsEditorEditing(false);
  }, [selectedClass]);

  const {
    data: classes,
    isLoading: classesLoading,
    error: classesError,
    refetch: refetchClasses,
  } = useRdfClasses(config, selectedLanguage);

  const propertiesQuery = useRdfProperties(
    config,
    selectedClass || undefined,
    selectedLanguage,
  );

  const objectPropertiesQuery = useRdfObjectProperties(
    config,
    selectedClass || undefined,
    selectedLanguage,
  );

  // Infinite paginated entity query (server-side filter via debounced value)
  const {
    data: entitiesData,
    // Also while the check for the entity index is still running, not only the list itself
    isPending: entitiesLoading,
    error: entitiesError,
    refetch: refetchEntities,
    isFetchingNextPage,
    isFetchNextPageError,
    hasNextPage,
    fetchNextPage,
  } = useInfiniteEntitiesByClass(
    config,
    selectedClass || "",
    selectedLanguage,
    debouncedFilter,
  );

  // Parallel count queries: total + filtered
  const { data: totalCount } = useEntityCountByClass(
    config,
    selectedClass || "",
    selectedLanguage,
    "", // no filter → total count
  );

  const { data: filteredCount } = useEntityCountByClass(
    config,
    selectedClass || "",
    selectedLanguage,
    debouncedFilter, // filtered count (same as total when no filter)
  );

  // Flatten all pages into a single array
  const entities = useMemo(
    () => entitiesData?.pages.flat() ?? [],
    [entitiesData],
  );

  // Set up virtualizer for the entity list
  const virtualizer = useVirtualizer({
    count: entities.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => ITEM_HEIGHT,
    overscan: 10,
  });

  // Fetch next page when user scrolls near the bottom of the container.
  // Uses a direct onScroll handler instead of watching virtualizer state,
  // because the scroll container is conditionally rendered and may not be
  // connected when the virtualizer initialises.
  const handleEntityListScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
      const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
      if (distanceFromBottom < 200 && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) {
        fetchNextPage();
      }
    },
    [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage],
  );

  // Every navigation that replaces the editor's content goes through this
  // guard, so unsaved edits are never dropped without asking.
  const guardNavigation = useCallback((navigate: () => void) => {
    if (isEditorEditing) {
      // Wrapped in a function: a bare function passed to setState is treated as an updater
      setPendingNavigation(() => navigate);
    } else {
      navigate();
    }
  }, [isEditorEditing]);

  const handleClassSelect = useCallback((classUri: string) => {
    if (classUri === selectedClass) return;
    guardNavigation(() => {
      setSelectedClass(classUri);
      setSelectedEntity(null);
      if (isRecording) {
        logEvent({ type: "class_selected", classUri });
      }
    });
  }, [guardNavigation, selectedClass, isRecording, logEvent]);

  const handleEntitySelect = useCallback((entityUri: string) => {
    if (entityUri === selectedEntity) return;
    guardNavigation(() => {
      setSelectedEntity(entityUri);
      if (isRecording && selectedClass) {
        logEvent({ type: "entity_selected", entityUri, classUri: selectedClass, source: "browser" });
      }
    });
  }, [guardNavigation, selectedEntity, isRecording, selectedClass, logEvent]);

  const handleEntityDeselect = useCallback(() => {
    guardNavigation(() => setSelectedEntity(null));
  }, [guardNavigation]);

  const handleDiscardConfirm = useCallback(() => {
    setIsEditorEditing(false);
    pendingNavigation?.();
    setPendingNavigation(null);
  }, [pendingNavigation]);

  const handleDiscardCancel = useCallback(() => {
    setPendingNavigation(null);
  }, []);

  // Build the count for the entity panel header: compact, because the header
  // has little room (see utils/formatCount.ts), with the exact numbers for a tooltip
  // (must be before early return to satisfy Rules of Hooks)
  const count = useMemo(() => {
    if (!selectedClass || totalCount == null) return null;
    const locale = i18n.language;
    if (debouncedFilter && filteredCount != null) {
      const label = (format: typeof formatCount) =>
        t("messages.entityCountFiltered", {
          shown: format(filteredCount, locale),
          total: format(totalCount, locale),
        });
      return { text: label(formatCount), exact: label(formatCountExact) };
    }
    return { text: formatCount(totalCount, locale), exact: formatCountExact(totalCount, locale) };
  }, [selectedClass, debouncedFilter, filteredCount, totalCount, t, i18n.language]);

  return (
    <Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "1fr",
            // Classes : entities : editor = 1 : 2 : 3. The entity list header holds a
            // filter field (see the header below), so it keeps twice the classes' room
            md: "minmax(150px, 1fr) minmax(260px, 2fr) minmax(360px, 3fr)",
          },
          gap: 3,
          height: { xs: "auto", md: "calc(100vh - 160px)" },
          overflow: { xs: "visible", md: "hidden" },
        }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", minWidth: 0, overflow: { xs: "visible", md: "hidden" } }}>
          <Paper
            elevation={1}
            sx={{
              height: { xs: "auto", md: "100%" },
              display: "flex",
              flexDirection: "column",
              containerType: "inline-size",
            }}
          >
            <Box sx={{ p: 2, borderBottom: 1, borderColor: "divider", height: 64, display: "flex", alignItems: "center", gap: 1 }}>
              <Typography
                variant="h6"
                sx={{ display: "flex", alignItems: "center", flexShrink: 0 }}
              >
                <Class sx={{ mr: 1 }} />
                {t("navigation.classes")}
              </Typography>
              {selectedClass && (
                <Chip
                  label={formatLabel(
                    classes?.find((c) => c.uri === selectedClass)?.label,
                    selectedClass,
                  )}
                  size="small"
                  color="primary"
                  variant="outlined"
                  // The class is highlighted in the list too: drop the chip where the
                  // panel is too narrow to show its name (it was cut to "Expre…")
                  sx={{ "@container (max-width: 280px)": { display: "none" } }}
                />
              )}
            </Box>

            {classesLoading ? (
              <Box sx={{ display: "flex", justifyContent: "center", p: 3 }}>
                <CircularProgress />
              </Box>
            ) : classesError && !classes ? (
              <LoadError error={classesError} onRetry={() => void refetchClasses()} />
            ) : !classes || classes.length === 0 ? (
              <Box sx={{ p: 3, textAlign: "center", color: "text.secondary" }}>
                {t("messages.noClassesFound")}
              </Box>
            ) : (
              <List sx={{ flex: 1, overflow: "auto", maxHeight: { xs: 280, md: "none" } }}>
                {classes.map((rdfClass) => (
                  <ListItem key={rdfClass.uri} disablePadding>
                    <ListItemButton
                      selected={selectedClass === rdfClass.uri}
                      onClick={() => handleClassSelect(rdfClass.uri)}
                    >
                      <ListItemText
                        primary={formatLabel(rdfClass.label, rdfClass.uri)}
                        secondary={rdfClass.comment}
                        slotProps={{ secondary: { noWrap: true } }}
                      />
                    </ListItemButton>
                  </ListItem>
                ))}
              </List>
            )}
          </Paper>
        </Box>

        <Box sx={{ display: "flex", flexDirection: "column", minWidth: 0, overflow: { xs: "visible", md: "hidden" } }}>
          <Paper
            elevation={1}
            sx={{
              height: { xs: "auto", md: "100%" },
              display: "flex",
              flexDirection: "column",
              // The header reacts to the width of this panel, not of the window
              containerType: "inline-size",
            }}
          >
            <Box
              sx={{
                p: 2,
                borderBottom: 1,
                borderColor: "divider",
                height: 64,
                display: "flex",
                alignItems: "center",
                gap: 1,
              }}
            >
              <Tooltip title={t("navigation.entities")}>
                <Typography
                  variant="h6"
                  sx={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0 }}
                >
                  <Description />
                  {/* Icon alone when the panel is too narrow to leave the filter room */}
                  <Box component="span" sx={{ "@container (max-width: 420px)": { display: "none" } }}>
                    {t("navigation.entities")}
                  </Box>
                </Typography>
              </Tooltip>

              {/* Count: "shown of total" when filtering, just the total otherwise */}
              {selectedClass && !entitiesLoading && count && (
                <Tooltip title={count.exact}>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    noWrap
                    sx={{ flexShrink: 0 }}
                  >
                    {count.text}
                  </Typography>
                </Tooltip>
              )}

              <TextField
                size="small"
                placeholder={t("labels.filter")}
                value={entityFilter}
                onChange={(e) => setEntityFilter(e.target.value)}
                disabled={!selectedClass}
                sx={{ flex: 1, minWidth: 130 }}
                aria-label={t("labels.filter")}
                slotProps={{
                  input: {
                    startAdornment: (
                      <Search
                        sx={{
                          mr: 1,
                          color: "action.active",
                          fontSize: "1rem",
                        }}
                      />
                    ),
                  },
                }}
              />

            </Box>

            {!selectedClass ? (
              <Box sx={{ p: 3, textAlign: "center", color: "text.secondary" }}>
                {t("messages.selectClass")}
              </Box>
            ) : entitiesLoading ? (
              <Box sx={{ display: "flex", justifyContent: "center", p: 3 }}>
                <CircularProgress />
              </Box>
            ) : entitiesError && !entitiesData ? (
              <LoadError error={entitiesError} onRetry={() => void refetchEntities()} />
            ) : entities.length === 0 ? (
              <Box sx={{ p: 3, textAlign: "center", color: "text.secondary" }}>
                {entityFilter
                  ? t("messages.noEntitiesMatching", { filter: entityFilter })
                  : t("messages.noEntitiesForClass")}
              </Box>
            ) : (
              <Box
                ref={scrollContainerRef}
                onScroll={handleEntityListScroll}
                sx={{
                  flex: 1,
                  overflow: "auto",
                  maxHeight: { xs: 360, md: "none" },
                }}
              >
                <List
                  disablePadding
                  sx={{
                    height: virtualizer.getTotalSize(),
                    position: "relative",
                  }}
                >
                  {virtualizer.getVirtualItems().map((virtualRow) => {
                    const entity = entities[virtualRow.index];
                    if (!entity) return null;
                    const isActiveEditing =
                      isEditorEditing && selectedEntity === entity.uri;
                    return (
                      <ListItem
                        key={`${selectedClass}-${entity.uri}`}
                        disablePadding
                        sx={{
                          position: "absolute",
                          top: 0,
                          left: 0,
                          width: "100%",
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                        ref={virtualizer.measureElement}
                        data-index={virtualRow.index}
                      >
                        <ListItemButton
                          selected={selectedEntity === entity.uri}
                          onClick={() => handleEntitySelect(entity.uri)}
                        >
                          <ListItemText
                            primary={
                              <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                                <Typography variant="body2" noWrap sx={{ flex: 1 }}>
                                  {formatEntityListLabel(entity.label, entity.uri)}
                                </Typography>
                                {isActiveEditing && (
                                  <Tooltip title={t("messages.entityBeingEdited")} placement="left">
                                    <Edit
                                      sx={{
                                        fontSize: "0.875rem",
                                        color: "warning.main",
                                        flexShrink: 0,
                                      }}
                                    />
                                  </Tooltip>
                                )}
                                <Tooltip title={entity.uri} placement="bottom-start">
                                  <Tag sx={{ fontSize: "0.875rem", color: "text.disabled", flexShrink: 0 }} />
                                </Tooltip>
                              </Box>
                            }
                            disableTypography
                          />
                        </ListItemButton>
                      </ListItem>
                    );
                  })}
                </List>

                {/* Loading indicator for next page */}
                {isFetchingNextPage && (
                  <Box sx={{ display: "flex", justifyContent: "center", py: 1 }}>
                    <CircularProgress size={20} />
                  </Box>
                )}
                {isFetchNextPageError && !isFetchingNextPage && (
                  <LoadError error={entitiesError} onRetry={() => void fetchNextPage()} />
                )}
              </Box>
            )}
          </Paper>
        </Box>

        <Box sx={{ display: "flex", flexDirection: "column", minWidth: 0, overflow: { xs: "visible", md: "hidden" } }}>
          <EntityEditor
            // A fresh editor per entity: the editor keeps unsaved edits across
            // server refreshes, so reusing it after "Discard and continue" would
            // show — and could save — the previous entity's form under the new URI.
            key={`${selectedClass ?? ""}|${selectedEntity ?? ""}`}
            config={config}
            classUri={selectedClass || ""}
            className={selectedClass
              ? formatLabel(classes?.find((c) => c.uri === selectedClass)?.label, selectedClass)
              : null}
            entityUri={selectedEntity}
            propertiesQuery={propertiesQuery}
            objectPropertiesQuery={objectPropertiesQuery}
            selectedLanguage={selectedLanguage}
            preferences={preferences}
            onEntitySaved={(saved) => {
              // Open what was just created instead of resetting to a blank form
              if (saved?.isNew) {
                setIsEditorEditing(false);
                setSelectedEntity(saved.entityUri);
              }
            }}
            onEntityDeselected={handleEntityDeselect}
            onEditingChange={(isEditing) => {
              setIsEditorEditing(isEditing);
              onEditingChange?.(isEditing);
            }}
            onRegisterSave={onRegisterSave}
            onRegisterDiscard={onRegisterDiscard}
          />
        </Box>
      </Box>
      {/* Unsaved changes guard for class, entity and "New" navigation */}
      <Dialog
        open={pendingNavigation !== null}
        onClose={handleDiscardCancel}
        aria-labelledby="switch-entity-dialog-title"
      >
        <DialogTitle id="switch-entity-dialog-title">
          {t("messages.switchEntityTitle")}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {t("messages.switchEntityMessage")}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleDiscardCancel}>
            {t("buttons.cancel")}
          </Button>
          <Button onClick={handleDiscardConfirm} color="warning" variant="contained">
            {t("messages.switchEntityConfirm")}
          </Button>
        </DialogActions>
      </Dialog>

    </Box>
  );
};

export default EntityBrowser;
