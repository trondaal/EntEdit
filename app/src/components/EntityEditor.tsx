import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Paper,
  Box,
  CircularProgress,
  Skeleton,
  Alert,
  Divider,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Tooltip,
  Button
} from "@mui/material";
import { DeleteForever } from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import type { SparqlEndpointConfig, RdfProperty, OrderedValue } from "../types/sparql";
import { getGraphVisualizationUrl, prepareWorkbenchRepository } from "../utils/graphUtils";
import {
  useWEMIProperties,
  useAgentProperties,
  useRelatedWorkProperties,
  useRelatedExpressionProperties,
  useRelatedManifestationProperties
} from "../hooks/useRelationshipQueries";
import LabelManager from "./LabelManager";
import LoadError from "./LoadError";
import TurtleExportDialog from "./TurtleExportDialog";
import EntityEditorHeader from "./EntityEditorHeader";
import DataPropertiesSection from "./DataPropertiesSection";
import EntityIdentitySection from "./EntityIdentitySection";
import ObjectPropertyGroup from "./ObjectPropertyGroup";
import { isValidUri, formatLabel, generateEntityUri } from "../utils/labelUtils";
import { useTurtleExportQuery } from "../hooks/useTurtleExportQuery";
import { EntityLabelsProvider, useEntityLabels, type EntityLabelsMap } from "../hooks/useEntityLabels";
import { PropertyViewContext, usePropertyViewState } from "../hooks/usePropertyView";
import { useEntityQuery, type LoadedEntity } from "../hooks/useEntityQueries";
import { useSortKeyProperties } from "../hooks/useSchemaQueries";
import { useEntityMutations } from "../hooks/useEntityMutations";
import { useLogging } from "../hooks/useLogging";
import type { CatalogingPreferences } from "../utils/catalogingStyle";
import { pruneDuplicateValues, pruneEmptyValues, RDFS_LABEL } from "../utils/entityUpdate";
import { visibleCount } from "../utils/propertyView";

// Stable empty map reference to avoid re-rendering context consumers while the
// batched labels query is in flight or returns no URIs.
const EMPTY_ENTITY_LABELS: EntityLabelsMap = new Map();
const NO_PROPERTIES: RdfProperty[] = [];

/** What the editor needs of a query it cannot show the form without. */
interface RequiredQuery {
  isLoading: boolean;
  /** Failed with nothing loaded earlier to show instead */
  isLoadingError: boolean;
  error: Error | null;
  refetch: () => unknown;
}

type PropertiesQuery = RequiredQuery & { data?: RdfProperty[] };

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";

interface EntityEditorProps {
  config: SparqlEndpointConfig;
  classUri: string;
  className: string | null;
  entityUri: string | null;
  propertiesQuery: PropertiesQuery;
  objectPropertiesQuery: PropertiesQuery;
  selectedLanguage: string;
  preferences: CatalogingPreferences;
  /** Called after a successful save; `savedEntityUri` is set for a new entity. */
  onEntitySaved: (saved?: { entityUri: string; isNew: boolean }) => void;
  onEntityDeselected?: () => void;
  onEditingChange?: (isEditing: boolean) => void;
  /** The handler resolves to null once saved, or to the reason it was not. */
  onRegisterSave?: (handler: (() => Promise<string | null>) | null) => void;
  onRegisterDiscard?: (handler: (() => void) | null) => void;
}

const EntityEditor: React.FC<EntityEditorProps> = ({
  config,
  classUri,
  className,
  entityUri,
  propertiesQuery,
  objectPropertiesQuery,
  selectedLanguage,
  preferences,
  onEntitySaved,
  onEntityDeselected,
  onEditingChange,
  onRegisterSave,
  onRegisterDiscard,
}) => {
  const { t } = useTranslation("entityEditor");

  const { data: properties = NO_PROPERTIES } = propertiesQuery;
  const { data: objectProperties = NO_PROPERTIES } = objectPropertiesQuery;

  // Fetch properties for the specialized sections
  const wemiQuery = useWEMIProperties(config, classUri, selectedLanguage);
  const { data: wemiProperties = NO_PROPERTIES } = wemiQuery;
  const agentQuery = useAgentProperties(config, classUri, selectedLanguage);
  const { data: agentProperties = NO_PROPERTIES } = agentQuery;

  // The sort key section (sort title, name, date) when the setting shows it.
  // Only shown keys are written on save: hidden ones stay as they are.
  const sortKeyQuery = useSortKeyProperties(config, classUri, selectedLanguage);
  const { data: sortKeyProperties = NO_PROPERTIES } = sortKeyQuery;
  const shownSortKeys = preferences.showSortKeys ? sortKeyProperties : NO_PROPERTIES;
  const managedDataProperties = useMemo(
    () => (shownSortKeys.length > 0 ? [...properties, ...shownSortKeys] : properties),
    [properties, shownSortKeys],
  );
  const relatedWorkQuery = useRelatedWorkProperties(config, classUri, selectedLanguage);
  const { data: relatedWorkProperties = NO_PROPERTIES } = relatedWorkQuery;
  const relatedExpressionQuery = useRelatedExpressionProperties(config, classUri, selectedLanguage);
  const { data: relatedExpressionProperties = NO_PROPERTIES } = relatedExpressionQuery;
  const relatedManifestationQuery = useRelatedManifestationProperties(config, classUri, selectedLanguage);
  const { data: relatedManifestationProperties = NO_PROPERTIES } = relatedManifestationQuery;

  const { logEvent } = useLogging();
  const [entityData, setEntityData] = useState<Record<string, OrderedValue[]>>({});
  const [isEditing, setIsEditing] = useState(!entityUri);
  // isDirty tracks actual user changes (separate from isEditing which controls form interactivity)
  // For new entities isEditing starts true but isDirty only becomes true after the user makes a change
  const [isDirty, setIsDirty] = useState(false);

  // Notify parent whenever dirty state changes (not edit mode, since new entities start in edit mode)
  useEffect(() => {
    onEditingChange?.(isDirty);
  }, [isDirty, onEditingChange]);
  const [selectedProperty, setSelectedProperty] = useState<string>("");
  const [customEntityUri, setCustomEntityUri] = useState<string>("");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [labelManagerOpen, setLabelManagerOpen] = useState(false);
  const [identityDialogOpen, setIdentityDialogOpen] = useState(false);
  const [turtleDialogOpen, setTurtleDialogOpen] = useState(false);
  const [entityLabels, setEntityLabels] = useState<
    Array<{ id: string; value: string; language: string }>
  >([]);

  const entityQuery = useEntityQuery(config, entityUri);
  const { data: existingEntity, dataUpdatedAt: entityLoadedAt } = entityQuery;
  // The version the form was filled from: what the user's changes are compared with, and
  // what a save checks for conflicts against. A version fetched while the user is editing
  // (a refresh, another save) must not take its place, or a change someone else made
  // would pass for what the form started from and be overwritten without a word.
  const [baseline, setBaseline] = useState<LoadedEntity | null>(null);
  // Set by a save until the saved version is loaded: that one is the new baseline
  // even if the user has started editing again in the meantime
  const savedVersionPendingRef = useRef(false);

  // The form can be neither shown nor saved until all of this is there: without the
  // properties it would lack fields, without the entity it would look empty
  const requiredQueries: RequiredQuery[] = [
    entityQuery,
    propertiesQuery,
    objectPropertiesQuery,
    wemiQuery,
    agentQuery,
    relatedWorkQuery,
    relatedExpressionQuery,
    relatedManifestationQuery,
    ...(preferences.showSortKeys ? [sortKeyQuery] : []),
  ];
  // Without a class there is no form to fill; the class list says what is wrong
  const failedQueries = classUri ? requiredQueries.filter((query) => query.isLoadingError) : [];
  const isLoadingAny = requiredQueries.some((query) => query.isLoading);
  const formUnavailable = isLoadingAny || failedQueries.length > 0;

  // Mirror isEditing/isDirty into refs so the sync effect below can read
  // committed values without depending on them — we want the effect to
  // re-run only when server data or the selected entity changes, not when
  // the user toggles edit mode.
  const isEditingRef = useRef(isEditing);
  const isDirtyRef = useRef(isDirty);
  useEffect(() => {
    isEditingRef.current = isEditing;
    isDirtyRef.current = isDirty;
  });

  // Sync local form state with the loaded server entity. Initialization-from-source
  // pattern, not derivable during render because we also clear edit/dirty flags.
  /* eslint-disable react-hooks/set-state-in-effect -- seed form state from the loaded entity */
  useEffect(() => {
    if (existingEntity) {
      // Don't overwrite in-progress edits when cache invalidation refreshes the data
      if (isEditingRef.current && isDirtyRef.current) {
        if (savedVersionPendingRef.current) setBaseline(existingEntity);
        return;
      }
      setBaseline(existingEntity);
      setEntityData(existingEntity.data);
      setIsEditing(false);
      setIsDirty(false);
      setEntityLabels(existingEntity.labels || []);
    } else if (!entityUri) {
      setBaseline(null);
      setEntityData({});
      setIsEditing(true);
      setIsDirty(false);
      setCustomEntityUri(""); // Clear custom URI for new entities
      setEntityLabels([]);
    }
  }, [existingEntity, entityUri]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // After the effect above, which reads the flag; by time, since a save that stored
  // nothing new loads an identical version, which does not run that effect
  useEffect(() => {
    savedVersionPendingRef.current = false;
  }, [entityLoadedAt]);

  // Section configurations for the object property groups
  const objectPropertySections = useMemo(() => [
    {
      key: "controlled",
      sectionTitleKey: "sections.controlledValues",
      addLabelKey: "common:labels.addCategory",
      selectorPromptKey: "messages.selectEntity",
      properties: objectProperties,
      statusFilter: "controlled property",
    },
    {
      key: "agents",
      sectionTitleKey: "sections.relatedAgents",
      addLabelKey: "common:labels.addAgent",
      selectorPromptKey: "messages.selectRelatedAgent",
      properties: agentProperties,
      statusFilter: "object property",
    },
    {
      key: "wemi",
      sectionTitleKey: "sections.wemiRelationships",
      addLabelKey: "common:labels.addWEMI",
      selectorPromptKey: "messages.selectWEMIEntity",
      properties: wemiProperties,
      statusFilter: "core wemi property",
    },
    {
      key: "relatedWorks",
      sectionTitleKey: "sections.relatedWorks",
      addLabelKey: "common:labels.addRelatedWork",
      selectorPromptKey: "messages.selectRelatedWork",
      properties: relatedWorkProperties,
      statusFilter: "object property",
    },
    {
      key: "relatedExpressions",
      sectionTitleKey: "sections.relatedExpressions",
      addLabelKey: "common:labels.addRelatedExpression",
      selectorPromptKey: "messages.selectRelatedExpression",
      properties: relatedExpressionProperties,
      statusFilter: "object property",
    },
    {
      key: "relatedManifestations",
      sectionTitleKey: "sections.relatedManifestations",
      addLabelKey: "common:labels.addRelatedManifestation",
      selectorPromptKey: "messages.selectRelatedManifestation",
      properties: relatedManifestationProperties,
      statusFilter: "object property",
    },
  ], [objectProperties, agentProperties, wemiProperties, relatedWorkProperties, relatedExpressionProperties, relatedManifestationProperties]);

  // Set of all object property URIs — used to distinguish object vs data properties when serializing
  const objectPropertyUris = useMemo(() => {
    const uris = new Set<string>();
    objectPropertySections.forEach((section) =>
      section.properties.forEach((p) => uris.add(p.uri)),
    );
    return uris;
  }, [objectPropertySections]);

  // Which values the user sees: collapsed properties and cut lists (see
  // utils/propertyView.ts). Read by every property list through the context.
  const propertyView = usePropertyViewState();

  // Collect the URI-typed object property values on screen so we can batch-fetch
  // their rdfs:label in a single SPARQL query instead of firing one query per
  // value (the old pattern in ObjectPropertyValue). Only the values shown are
  // asked for: an author with thousands of works would otherwise send them all
  // on every load, whatever is collapsed. The resolved map is provided through
  // EntityLabelsProvider and consumed by ObjectPropertyValue.
  const relatedEntityUris = useMemo(() => {
    const uris: string[] = [];
    for (const [property, values] of Object.entries(entityData)) {
      const isObjectProp = objectPropertyUris.has(property);
      const visible = visibleCount(values.length, propertyView.shown.get(property), {
        isEditing,
        collapsed: propertyView.collapsed.has(property),
      });
      for (const v of values.slice(0, visible)) {
        if ((isObjectProp || v.isUri) && v.value) uris.push(v.value);
      }
    }
    return uris;
  }, [entityData, objectPropertyUris, propertyView.shown, propertyView.collapsed, isEditing]);

  // "Hide all values" collapses every property that has values; "show all" undoes
  // whatever was collapsed, one by one or together.
  const collapsibleProperties = useMemo(
    () =>
      Object.entries(entityData)
        .filter(([property, values]) => values.length > 0 && property !== RDF_TYPE)
        .map(([property]) => property),
    [entityData],
  );
  const { collapsed: collapsedProperties, collapseAll, expandAll } = propertyView;
  const handleToggleCollapseAll = useCallback(() => {
    if (collapsedProperties.size > 0) expandAll();
    else collapseAll(collapsibleProperties);
  }, [collapsedProperties, collapseAll, expandAll, collapsibleProperties]);

  const { data: relatedEntityLabels } = useEntityLabels(
    config,
    relatedEntityUris,
    selectedLanguage,
  );

  const handleGenerateUri = useCallback(() => {
    setCustomEntityUri(generateEntityUri(classUri));
    setIsDirty(true);
  }, [classUri]);

  // "Create another" in the post-save snackbar: back to an empty form.
  const handleNewEntity = useCallback(() => onEntityDeselected?.(), [onEntityDeselected]);

  // Called by useEntityMutations on successful save. Resets the create form
  // for new entities, or flips out of edit mode for existing ones, then bubbles
  // up to the parent so the entity list can refresh.
  const handleSaveSuccess = useCallback(
    ({ isNew, savedEntityUri }: { isNew: boolean; savedEntityUri: string }) => {
      savedVersionPendingRef.current = true;
      setIsEditing(false);
      setIsDirty(false);
      // Rows left empty, and repeats of a value already recorded, were not
      // written; they must not linger in the form as though they had been.
      setEntityData((prev) => pruneDuplicateValues(pruneEmptyValues(prev)));
      if (isNew) {
        // The parent selects the entity just created, so the user can see
        // what was stored and carry on adding relationships to it.
        setCustomEntityUri("");
        setSelectedProperty("");
      }
      onEntitySaved({ entityUri: savedEntityUri, isNew });
    },
    [onEntitySaved],
  );

  // Called by useEntityMutations on successful delete.
  const handleDeleteSuccess = useCallback(() => {
    setDeleteDialogOpen(false);
    onEntityDeselected?.();
    onEntitySaved();
  }, [onEntityDeselected, onEntitySaved]);

  const {
    handleSave,
    handleDelete,
    saving,
    deleting,
    saveError,
    deleteError,
    clearSaveError,
    clearDeleteError,
  } = useEntityMutations({
    config,
    classUri,
    entityUri,
    customEntityUri,
    entityData,
    entityLabels,
    existingEntity: baseline,
    properties: managedDataProperties,
    objectPropertyUris,
    onSaveSuccess: handleSaveSuccess,
    onDeleteSuccess: handleDeleteSuccess,
    onCreateAnother: handleNewEntity,
  });

  // Reset the create form when the user switches class (only for new entities).
  // Placed after useEntityMutations so clearSaveError is in scope.
  /* eslint-disable react-hooks/set-state-in-effect -- form reset on class change */
  useEffect(() => {
    if (!entityUri) {
      setEntityData({});
      setCustomEntityUri("");
      setSelectedProperty("");
      clearSaveError();
      setIsEditing(true);
      setIsDirty(false);
      setEntityLabels([]);
    }
  }, [classUri, entityUri, clearSaveError]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // A new entity needs at least one value or label; an existing entity needs a
  // change. Otherwise Save would create an empty entity or rewrite unchanged data.
  const hasContent = useMemo(
    () =>
      entityLabels.some((l) => l.value.trim()) ||
      Object.values(entityData).some((values) => values.some((v) => v.value.trim())),
    [entityData, entityLabels],
  );
  const missingRequired = !entityUri
    ? [
        preferences.requireIdentifier && !customEntityUri.trim()
          ? t("common:labels.identifier", { ns: "common" })
          : null,
        preferences.requireLabel && !entityLabels.some((l) => l.value.trim())
          ? t("common:labels.labels", { ns: "common" })
          : null,
      ].filter(Boolean)
    : [];

  // An empty row is not a change: adding one must not offer a save that
  // writes nothing and then reports success.
  const hasEffectiveChanges = useMemo(() => {
    if (!isDirty) return false;
    const dataChanged =
      JSON.stringify(pruneEmptyValues(entityData)) !==
      JSON.stringify(pruneEmptyValues(baseline?.data ?? {}));
    const labelsOf = (labels: Array<{ value: string; language: string }>) =>
      JSON.stringify(
        labels
          .filter((l) => l.value.trim())
          .map((l) => ({ value: l.value, language: l.language })),
      );
    return dataChanged || labelsOf(entityLabels) !== labelsOf(baseline?.labels ?? []);
  }, [isDirty, entityData, entityLabels, baseline]);

  const saveBlockedReason = formUnavailable
    ? t("tooltips.notLoaded")
    : entityUri
    ? (hasEffectiveChanges ? null : t("tooltips.noChanges"))
    : !hasContent
      ? t("tooltips.nothingToSave")
      : missingRequired.length > 0
        ? t("tooltips.requiredMissing", { fields: missingRequired.join(", ") })
        : null;

  const requestSave = useCallback(() => {
    if (saveBlockedReason) return;
    handleSave();
  }, [saveBlockedReason, handleSave]);

  const getGraphUrl = useMemo(
    () => entityUri ? getGraphVisualizationUrl(config.url, entityUri) : null,
    [entityUri, config.url]
  );

  const handleOpenGraph = useCallback((event: React.MouseEvent) => {
    // Seed the Workbench's repository first, so the visualization opens on the
    // graph rather than on its repository chooser. Done before the modifier-key
    // check so a Ctrl/Cmd-click, which follows the href directly, benefits too.
    prepareWorkbenchRepository(config.url);
    if (entityUri) logEvent({ type: "graph_visualization_opened", entityUri, source: "editor" });

    // If user is holding Ctrl/Cmd, let the default link behavior work
    if (event.ctrlKey || event.metaKey) {
      return;
    }

    event.preventDefault();

    if (!getGraphUrl) return;

    // Open in new tab with security attributes
    window.open(getGraphUrl, "_blank", "noopener,noreferrer");
  }, [getGraphUrl, config.url, logEvent, entityUri]);

  const getPropertyLabel = useCallback((propertyUri: string) => {
    const property =
      properties.find((p) => p.uri === propertyUri) ??
      sortKeyProperties.find((p) => p.uri === propertyUri);
    return formatLabel(property?.label, propertyUri);
  }, [properties, sortKeyProperties]);

  const handleLabelsSave = useCallback((
    labels: Array<{ id: string; value: string; language: string }>,
  ) => {
    setEntityLabels(labels);
    setLabelManagerOpen(false);
    setIsEditing(true); // Ensure form is in edit mode
    setIsDirty(true);   // Mark entity as having unsaved changes
    logEvent({ type: "property_edited", entityUri, classUri, propertyUri: RDFS_LABEL, action: "labels_changed" });
  }, [logEvent, entityUri, classUri]);

  const addProperty = useCallback((propertyUri: string) => {
    if (propertyUri && isEditing) {
      setEntityData((prev) => {
        const currentValues = prev[propertyUri] || [];
        const maxOrder = currentValues.length > 0
          ? Math.max(...currentValues.map((v) => v.order)) + 1
          : 0;
        return {
          ...prev,
          [propertyUri]: [...currentValues, { value: "", order: maxOrder }],
        };
      });
      setIsDirty(true);
      logEvent({ type: "property_edited", entityUri, classUri, propertyUri, action: "added" });
    }
  }, [isEditing, logEvent, entityUri, classUri]);

  const addObjectProperty = useCallback((propertyUri: string, entityUri: string) => {
    if (propertyUri && entityUri) {
      setEntityData((prev) => {
        const currentValues = prev[propertyUri] || [];
        const maxOrder = currentValues.length > 0
          ? Math.max(...currentValues.map((v) => v.order)) + 1
          : 0;
        return {
          ...prev,
          [propertyUri]: [...currentValues, { value: entityUri, order: maxOrder, isUri: true }],
        };
      });
      setIsDirty(true);
    }
  }, []);

  const updatePropertyValueLanguage = useCallback((
    property: string,
    index: number,
    language: string,
  ) => {
    setEntityData((prev) => {
      const values = [...(prev[property] || [])];
      values[index] = { ...values[index], lang: language || undefined };
      return { ...prev, [property]: values };
    });
    setIsDirty(true);
    logEvent({ type: "property_edited", entityUri, classUri, propertyUri: property, action: "language_changed" });
  }, [logEvent, entityUri, classUri]);

  const updatePropertyValue = useCallback((
    property: string,
    index: number,
    value: string,
  ) => {
    setEntityData((prev) => {
      const values = [...(prev[property] || [])];
      values[index] = { ...values[index], value };
      return {
        ...prev,
        [property]: values,
      };
    });
    setIsDirty(true);
  }, []);

  const removePropertyValue = useCallback((property: string, index: number) => {
    setEntityData((prev) => {
      const values = prev[property] || [];
      const newValues = values.filter((_, i) => i !== index);
      if (newValues.length === 0) {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { [property]: _, ...rest } = prev;
        return rest;
      } else {
        return {
          ...prev,
          [property]: newValues,
        };
      }
    });
    setIsDirty(true);
  }, []);

  // A data value removed; a removed relationship is logged by ObjectPropertyGroup,
  // which knows its target and section
  const removeDataValue = useCallback((property: string, index: number) => {
    logEvent({ type: "property_edited", entityUri, classUri, propertyUri: property, action: "removed" });
    removePropertyValue(property, index);
  }, [logEvent, entityUri, classUri, removePropertyValue]);

  const reorderPropertyValues = useCallback((property: string, fromIndex: number, toIndex: number) => {
    setEntityData((prev) => {
      const values = [...(prev[property] || [])];
      const [moved] = values.splice(fromIndex, 1);
      values.splice(toIndex, 0, moved);
      // Re-assign sequential order values
      const reordered = values.map((v, i) => ({ ...v, order: i }));
      return {
        ...prev,
        [property]: reordered,
      };
    });
    setIsDirty(true);
    logEvent({ type: "property_edited", entityUri, classUri, propertyUri: property, action: "reordered" });
  }, [logEvent, entityUri, classUri]);

  const uriError = useMemo(() => {
    return customEntityUri && !isValidUri(customEntityUri);
  }, [customEntityUri]);

  // Primary label for the header and delete confirmation dialog
  const primaryEntityLabel = useMemo(() => {
    if (!entityLabels.length) return null;
    const langMatch = entityLabels.find((l) => l.language === selectedLanguage);
    if (langMatch) return langMatch.value;
    const noLangMatch = entityLabels.find((l) => l.language === "");
    if (noLangMatch) return noLangMatch.value;
    return entityLabels[0].value;
  }, [entityLabels, selectedLanguage]);

  const entityDisplayName = primaryEntityLabel || entityUri || "";

  // Ctrl/Cmd+S keyboard shortcut to save while editing
  useEffect(() => {
    if (!isEditing) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        if (!e.repeat) requestSave(); // holding the keys down is one save
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isEditing, requestSave]);

  // Additional handlers for the header component
  const handleEdit = useCallback(() => {
    setIsEditing(true);
    logEvent({ type: "edit_mode_entered", entityUri, classUri });
  }, [logEvent, entityUri, classUri]);

  const performCancel = useCallback(() => {
    logEvent({ type: "edit_cancelled", entityUri, classUri, hadChanges: isDirtyRef.current });
    setIsEditing(false);
    setIsDirty(false);
    // Back to the version loaded last, which can be newer than the one edited
    setBaseline(existingEntity ?? null);
    setEntityData(existingEntity?.data || {});
    setEntityLabels(existingEntity?.labels || []);
    setDiscardDialogOpen(false);
    clearSaveError(); // it was about the edits just dropped
  }, [existingEntity, logEvent, entityUri, classUri, clearSaveError]);

  // "Save & refresh" in the header: what cannot be saved has to be said, or the
  // user is told that all went well. Edits that change nothing are simply dropped.
  const saveForRefresh = useCallback(async (): Promise<string | null> => {
    if (!saveBlockedReason) return handleSave();
    if (formUnavailable || !entityUri || hasEffectiveChanges) return saveBlockedReason;
    performCancel();
    return null;
  }, [saveBlockedReason, handleSave, formUnavailable, entityUri, hasEffectiveChanges, performCancel]);

  useEffect(() => {
    if (!onRegisterSave) return;
    onRegisterSave(isDirty ? saveForRefresh : null);
    return () => onRegisterSave(null);
  }, [isDirty, saveForRefresh, onRegisterSave]);

  // Register/unregister discard handler so the header Refresh button's
  // "Discard & refresh" option can drop unsaved edits before invalidation.
  useEffect(() => {
    if (!onRegisterDiscard) return;
    onRegisterDiscard(isDirty ? performCancel : null);
    return () => onRegisterDiscard(null);
  }, [isDirty, performCancel, onRegisterDiscard]);

  const handleCancel = useCallback(() => {
    const dataChanged =
      JSON.stringify(entityData) !==
      JSON.stringify(baseline?.data ?? {});
    const labelsChanged =
      JSON.stringify(
        entityLabels.map((l) => ({ value: l.value, language: l.language })),
      ) !==
      JSON.stringify(
        (baseline?.labels ?? []).map((l) => ({
          value: l.value,
          language: l.language,
        })),
      );
    if (dataChanged || labelsChanged) {
      setDiscardDialogOpen(true);
    } else {
      performCancel();
    }
  }, [entityData, entityLabels, baseline, performCancel]);
  const handleDeleteDialog = useCallback(() => {
    clearDeleteError(); // of an earlier attempt
    setDeleteDialogOpen(true);
  }, [clearDeleteError]);
  const handleEditLabels = useCallback(() => setLabelManagerOpen(true), []);

  // Turtle export
  const { bindings: turtleBindings, isLoading: turtleLoading, error: turtleError, refetch: fetchTurtle } = useTurtleExportQuery(config, entityUri);
  const handleExportTurtle = useCallback(() => {
    setTurtleDialogOpen(true);
    void fetchTurtle();
  }, [fetchTurtle]);

  const handlePropertySelect = useCallback((propertyUri: string) => {
    addProperty(propertyUri);
    setSelectedProperty("");
  }, [addProperty]);

  if (isLoadingAny) {
    return (
      <Paper
        elevation={1}
        sx={{ height: { xs: "auto", md: "100%" }, display: "flex", flexDirection: "column" }}
      >
        {/* Skeleton header row */}
        <Box sx={{ px: 2, py: 1, borderBottom: 1, borderColor: "divider", display: "flex", gap: 1 }}>
          <Skeleton variant="rounded" width={80} height={32} />
          <Skeleton variant="rounded" width={80} height={32} />
          <Skeleton variant="rounded" width={80} height={32} />
        </Box>
        {/* Skeleton body */}
        <Box sx={{ p: 3, flex: 1 }}>
          {/* URI row */}
          <Skeleton variant="rounded" height={38} sx={{ mb: 2 }} />
          {/* Section header */}
          <Skeleton variant="text" width="40%" sx={{ mb: 1 }} />
          {/* Three property rows */}
          <Skeleton variant="rounded" height={40} sx={{ mb: 1.5 }} />
          <Skeleton variant="rounded" height={40} sx={{ mb: 1.5 }} />
          <Skeleton variant="rounded" height={40} sx={{ mb: 2 }} />
          <Divider sx={{ my: 1.5 }} />
          {/* Second section header */}
          <Skeleton variant="text" width="35%" sx={{ mb: 1 }} />
          <Skeleton variant="rounded" height={40} sx={{ mb: 1.5 }} />
          <Skeleton variant="rounded" height={40} />
        </Box>
      </Paper>
    );
  }

  // Not an empty form: that would look like an entity without values
  if (failedQueries.length > 0) {
    return (
      <Paper elevation={1} sx={{ height: { xs: "auto", md: "100%" } }}>
        <LoadError
          error={failedQueries[0].error}
          onRetry={() => failedQueries.forEach((query) => void query.refetch())}
          note={isDirty ? t("messages.editsKept") : undefined}
        />
      </Paper>
    );
  }

  return (
    <Paper elevation={1} sx={{ height: { xs: "auto", md: "100%" }, display: "flex", flexDirection: "column" }}>
      <EntityEditorHeader
        entityUri={entityUri}
        entityLabel={primaryEntityLabel}
        className={className}
        isEditing={isEditing}
        saving={saving}
        uriError={!!uriError}
        classUri={classUri}
        graphUrl={getGraphUrl}
        onSave={requestSave}
        onEdit={handleEdit}
        onCancel={handleCancel}
        onDelete={handleDeleteDialog}
        onNew={handleNewEntity}
        onOpenGraph={handleOpenGraph}
        onExportTurtle={handleExportTurtle}
        isDirty={isDirty}
        saveBlockedReason={saveBlockedReason}
        canCollapse={!isEditing && !!entityUri && collapsibleProperties.length > 0}
        anyCollapsed={collapsedProperties.size > 0}
        onToggleCollapseAll={handleToggleCollapseAll}
        onEditIdentity={
          preferences.showIdentifier && preferences.showLabels
            ? undefined
            : () => setIdentityDialogOpen(true)
        }
      />

      <Box sx={{ p: 3, flex: 1, overflow: "auto" }}>
        {saveError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {saveError}
          </Alert>
        )}

        <Tooltip
          title={!classUri ? t("messages.selectClass") : ""}
          placement="top"
          disableHoverListener={!!classUri}
        >
          <Box>
            <Box
              sx={{
                opacity: classUri ? 1 : 0.45,
                pointerEvents: classUri ? "auto" : "none",
                transition: "opacity 0.2s",
              }}
            >
        <EntityIdentitySection
          showIdentifier={preferences.showIdentifier}
          showLabels={preferences.showLabels}
          requireIdentifier={preferences.requireIdentifier}
          onGenerateUri={handleGenerateUri}
          entityUri={entityUri}
          customEntityUri={customEntityUri}
          onCustomEntityUriChange={(value) => {
            setCustomEntityUri(value);
            setIsDirty(true);
          }}
          uriError={!!uriError}
          labels={entityLabels}
          isEditing={isEditing}
          onEditLabels={handleEditLabels}
        />

        <PropertyViewContext.Provider value={propertyView}>
        <DataPropertiesSection
          entityData={entityData}
          showInferredMarks={preferences.showInferredMarks}
          showLanguageTags={preferences.showLanguageTags}
          onUpdateValueLanguage={updatePropertyValueLanguage}
          properties={properties}
          isEditing={isEditing}
          classUri={classUri}
          selectedProperty={selectedProperty}
          onPropertySelect={handlePropertySelect}
          onUpdateValue={updatePropertyValue}
          onRemoveValue={removeDataValue}
          onReorderValues={reorderPropertyValues}
          getPropertyLabel={getPropertyLabel}
        />

        <EntityLabelsProvider value={relatedEntityLabels ?? EMPTY_ENTITY_LABELS}>
          {objectPropertySections.map((section) => (
            <ObjectPropertyGroup
              key={section.key}
              config={config}
              sectionTitle={t(section.sectionTitleKey)}
              sectionKey={section.key}
              entityUri={entityUri}
              addLabel={t(section.addLabelKey, { ns: "common" })}
              selectorPromptLabel={t(section.selectorPromptKey)}
              properties={section.properties}
              statusFilter={section.statusFilter}
              entityData={entityData}
              isEditing={isEditing}
              showInferredMarks={preferences.showInferredMarks}
              classUri={classUri}
              selectedLanguage={selectedLanguage}
              onUpdateValue={updatePropertyValue}
              onRemoveValue={removePropertyValue}
              onReorderValues={reorderPropertyValues}
              onAddProperty={addObjectProperty}
            />
          ))}
        </EntityLabelsProvider>

        {/* Sort keys: the forms the search sorts by, in a section of their own
            that a setting shows (utils/searchSort.ts, profile entedit:P17–P19) */}
        {shownSortKeys.length > 0 && (
          <>
          <Divider sx={{ my: 1.5 }} />
          <DataPropertiesSection
            entityData={entityData}
            showInferredMarks={preferences.showInferredMarks}
            showLanguageTags={false}
            onUpdateValueLanguage={updatePropertyValueLanguage}
            properties={shownSortKeys}
            isEditing={isEditing}
            classUri={classUri}
            selectedProperty={selectedProperty}
            onPropertySelect={handlePropertySelect}
            onUpdateValue={updatePropertyValue}
            onRemoveValue={removeDataValue}
            onReorderValues={reorderPropertyValues}
            getPropertyLabel={getPropertyLabel}
            title={t("sections.sortKeys")}
            singleValued
          />
          </>
        )}
        </PropertyViewContext.Provider>
            </Box>
          </Box>
        </Tooltip>
      </Box>

      {/* Whatever the cataloguing style keeps off the form stays reachable here */}
      <Dialog
        open={identityDialogOpen}
        onClose={() => setIdentityDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>{t("sections.identity")}</DialogTitle>
        <DialogContent>
          <EntityIdentitySection
            hideHeading
            showIdentifier
            showLabels
            requireIdentifier={preferences.requireIdentifier}
            onGenerateUri={handleGenerateUri}
            entityUri={entityUri}
            customEntityUri={customEntityUri}
            onCustomEntityUriChange={(value) => {
              setCustomEntityUri(value);
              setIsDirty(true);
            }}
            uriError={!!uriError}
            labels={entityLabels}
            isEditing={isEditing}
            onEditLabels={handleEditLabels}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setIdentityDialogOpen(false)}>
            {t("common:buttons.close", { ns: "common" })}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Label Manager Dialog */}
      <LabelManager
        open={labelManagerOpen}
        onClose={() => setLabelManagerOpen(false)}
        onSave={handleLabelsSave}
        initialLabels={entityLabels}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        aria-labelledby="delete-dialog-title"
        aria-describedby="delete-dialog-description"
      >
        <DialogTitle id="delete-dialog-title">{t("dialogs.delete.title")}</DialogTitle>
        <DialogContent>
          <DialogContentText id="delete-dialog-description">
            {t("dialogs.delete.message")}
          </DialogContentText>
          <DialogContentText sx={{ mt: 1, fontWeight: "bold" }}>
            {t("dialogs.delete.entityLabel", { entityName: entityDisplayName })}
          </DialogContentText>
          {deleteError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {deleteError}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setDeleteDialogOpen(false)}
            disabled={deleting}
          >
            {t("common:buttons.cancel", { ns: "common" })}
          </Button>
          <Button
            onClick={handleDelete}
            color="error"
            variant="contained"
            disabled={deleting}
            startIcon={
              deleting ? <CircularProgress size={16} /> : <DeleteForever />
            }
          >
            {deleting ? t("common:buttons.deleting", { ns: "common" }) : t("common:buttons.delete", { ns: "common" })}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Turtle Export Dialog */}
      <TurtleExportDialog
        open={turtleDialogOpen}
        onClose={() => setTurtleDialogOpen(false)}
        bindings={turtleBindings}
        isLoading={turtleLoading}
        error={turtleError}
        entityUri={entityUri}
        config={config}
      />

      {/* Discard Changes Confirmation Dialog */}
      <Dialog
        open={discardDialogOpen}
        onClose={() => setDiscardDialogOpen(false)}
        aria-labelledby="discard-dialog-title"
        aria-describedby="discard-dialog-description"
      >
        <DialogTitle id="discard-dialog-title">
          {t("dialogs.discard.title")}
        </DialogTitle>
        <DialogContent>
          <DialogContentText id="discard-dialog-description">
            {t("dialogs.discard.message")}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDiscardDialogOpen(false)}>
            {t("common:buttons.cancel", { ns: "common" })}
          </Button>
          <Button onClick={performCancel} color="warning" variant="contained">
            {t("dialogs.discard.confirm")}
          </Button>
        </DialogActions>
      </Dialog>

    </Paper>
  );
};

export default EntityEditor;
