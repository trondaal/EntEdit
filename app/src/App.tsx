import { useState, useEffect, useMemo, useRef, useCallback, lazy, Suspense, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import { CssBaseline, Box, CircularProgress, Typography, Tabs, Tab } from "@mui/material";
import { useTranslation } from "react-i18next";
import { SnackbarProvider } from "notistack";
import { queryClient } from "./utils/queryClient";
import { invalidateAllEntityData, reloadAfterConnectionChange } from "./utils/queryInvalidation";
import { LoggingProvider } from "./contexts/LoggingContext";
import { useLogging } from "./hooks/useLogging";
import { ResultDisplayContext } from "./hooks/useResultDisplay";
import { toResultColors } from "./utils/resultColors";
import { diffEndpoint, diffPreferences } from "./utils/interactionLog";
import AppHeader from "./components/AppHeader";
import TabErrorBoundary from "./components/TabErrorBoundary";
import { isSupportedLanguage } from "./utils/sparqlFragments";
import RelationshipVisibilityDialog from "./components/RelationshipVisibilityDialog";
const EntityBrowser = lazy(() => import("./components/EntityBrowser"));
const SearchInterface = lazy(() => import("./components/SearchInterface"));
const ConfigurationWizard = lazy(() => import("./components/ConfigurationWizard"));
import type { SparqlEndpointConfig } from "./types/sparql";
import {
  loadConfiguration,
  saveConfiguration,
  clearConfiguration,
  getDefaultConfiguration,
  getDefaultEndpointUrl,
  getRepositoryEndpointUrl,
  type AppConfiguration
} from "./utils/configManager";
import {
  applyStyleOverride,
  mergeChangedPreferences,
  DEFAULT_PREFERENCES,
  type CatalogingPreferences,
} from "./utils/catalogingStyle";

const theme = createTheme({
  components: {
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          "&.Mui-disabled": {
            "& .MuiOutlinedInput-notchedOutline": {
              borderColor: "rgba(0, 0, 0, 0.23)",
            },
          },
          "&:focus-within": {
            boxShadow: "0 0 0 3px rgba(139, 92, 42, 0.18)",
          },
        },
      },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: {
          "&:focus-visible": {
            outline: "3px solid",
            outlineColor: "#8B5C2A",
            outlineOffset: "2px",
            backgroundColor: "rgba(139, 92, 42, 0.06)",
          },
          "&.Mui-selected": {
            backgroundColor: "rgba(139, 92, 42, 0.10)",
            "&:hover": {
              backgroundColor: "rgba(139, 92, 42, 0.15)",
            },
          },
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          "&:focus-visible": {
            outline: "3px solid",
            outlineColor: "#8B5C2A",
            outlineOffset: "2px",
          },
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          "&:focus-visible": {
            outline: "3px solid",
            outlineColor: "#8B5C2A",
            outlineOffset: "2px",
          },
        },
      },
    },
    MuiAppBar: {
      styleOverrides: {
        root: {
          background: "linear-gradient(135deg, #3D2E1F 0%, #5C3D2E 100%)",
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          fontWeight: 500,
          letterSpacing: "0.02em",
          "&.Mui-selected": {
            fontWeight: 600,
          },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          borderColor: "rgba(139, 92, 42, 0.12)",
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          fontWeight: 500,
        },
      },
    },
  },
  palette: {
    mode: "light",
    primary: {
      main: "#8B5C2A",
      light: "#B07D3A",
      dark: "#5C3D1C",
      contrastText: "#FFFFFF",
    },
    secondary: {
      // Darkened from #C2713A so white text on a filled control reaches
      // the WCAG 4.5:1 minimum (was 3.67:1).
      main: "#A85F2C",
      light: "#E09060",
      dark: "#8E4F24",
      contrastText: "#FFFFFF",
    },
    background: {
      default: "#FAF8F5",
      paper: "#FFFFFF",
    },
    text: {
      primary: "rgba(45, 30, 15, 0.87)",
      secondary: "rgba(45, 30, 15, 0.60)",
      disabled: "rgba(45, 30, 15, 0.45)",
    },
    divider: "rgba(139, 92, 42, 0.12)",
    // `main` carries white text on filled buttons, so each one meets 4.5:1
    // against #FFFFFF; the dark tints stay for text on the light backgrounds.
    info: {
      main: "#4E6F92",
      light: "#E8F0F7",
      dark: "#3D5A7A",
      contrastText: "#FFFFFF",
    },
    success: {
      main: "#4A7A4C",
      light: "#E6F2E6",
      dark: "#3D6B3F",
      contrastText: "#FFFFFF",
    },
    warning: {
      main: "#A55A28",
      light: "#FFF3E0",
      dark: "#8E4F24",
      contrastText: "#FFFFFF",
    },
    error: {
      main: "#C0392B",
      light: "#FDECEA",
      dark: "#8B2820",
      contrastText: "#FFFFFF",
    },
    grey: {
      50: "#FAF8F5",
      100: "#F5F0EB",
      200: "#E8E0D8",
      300: "#D4C8BC",
      400: "#B0A090",
      500: "#8C7A68",
      600: "#6B5B4D",
      700: "#4A3D32",
      800: "#3D2E1F",
      900: "#2A1F14",
    },
    action: {
      hover: "rgba(139, 92, 42, 0.06)",
      selected: "rgba(139, 92, 42, 0.10)",
      focus: "rgba(139, 92, 42, 0.12)",
    },
  },
  typography: {
    fontFamily: '"Inter", "Roboto", "Helvetica", "Arial", sans-serif',
    subtitle1: {
      color: "rgba(45, 30, 15, 0.60)",
      fontWeight: 600,
    },
    h6: {
      fontWeight: 600,
      letterSpacing: "-0.01em",
    },
  },
});

/** One tab: an error in it, or its code still loading, leaves the rest of the app alone. */
function TabContent({ children, onError }: { children: ReactNode; onError?: () => void }) {
  return (
    <TabErrorBoundary onError={onError}>
      <Suspense fallback={<Box sx={{ display: "flex", justifyContent: "center", pt: 8 }}><CircularProgress /></Box>}>
        {children}
      </Suspense>
    </TabErrorBoundary>
  );
}

function App() {
  return (
    <LoggingProvider>
      <AppInner />
    </LoggingProvider>
  );
}

function AppInner() {
  const { t, i18n } = useTranslation();
  const [appConfig, setAppConfig] = useState<AppConfiguration | null>(null);
  const [loading, setLoading] = useState(true);
  const [showWizard, setShowWizard] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const [relationshipsOpen, setRelationshipsOpen] = useState(false);
  const [isEditorDirty, setIsEditorDirty] = useState(false);
  // Refs holding the active editor's save / discard functions (if any).
  // EntityEditor registers/unregisters these based on its dirty state, so the
  // header Refresh button can offer "Save & refresh" and "Discard & refresh"
  // without prop-drilling the editor's mutators back up through the tree.
  const saveHandlerRef = useRef<(() => Promise<string | null>) | null>(null);
  const discardHandlerRef = useRef<(() => void) | null>(null);
  const registerEditorSave = useCallback(
    (handler: (() => Promise<string | null>) | null) => {
      saveHandlerRef.current = handler;
    },
    [],
  );
  const registerEditorDiscard = useCallback(
    (handler: (() => void) | null) => {
      discardHandlerRef.current = handler;
    },
    [],
  );
  const { logEvent, isRecording } = useLogging();
  // Resolves to null when refreshed, or to the reason the edits could not be saved first: then
  // nothing is reloaded. Rejects when the data could not be fetched.
  const handleRefresh = useCallback(async (saveFirst: boolean): Promise<string | null> => {
    logEvent({
      type: "data_refreshed",
      savedFirst: saveFirst,
      discardedEdits: !saveFirst && discardHandlerRef.current !== null,
    });
    if (saveFirst) {
      const notSaved = saveHandlerRef.current ? await saveHandlerRef.current() : null;
      if (notSaved) return notSaved;
    } else if (discardHandlerRef.current) {
      // Dirty + user chose Discard: reset editor state so the refetched data
      // is actually shown (EntityEditor guards against clobbering unsaved edits).
      discardHandlerRef.current();
    }
    await invalidateAllEntityData(queryClient);
    return null;
  }, [logEvent]);

  // Queries are cached by address, so a changed login has to ask again by itself. In an
  // effect, once the queries on screen have been given the new login.
  const connection = appConfig?.isConfigured
    ? JSON.stringify([appConfig.endpoint.url, appConfig.endpoint.username, appConfig.endpoint.password])
    : null;
  const previousConnectionRef = useRef(connection);
  useEffect(() => {
    const previous = previousConnectionRef.current;
    previousConnectionRef.current = connection;
    if (previous === null || previous === connection) return;
    // Back in the setup wizard, nothing is on screen and nothing loaded is worth keeping
    if (connection === null) queryClient.clear();
    else void reloadAfterConnectionChange(queryClient);
  }, [connection]);

  // Ask the browser to confirm reload/close while the editor has unsaved edits
  useEffect(() => {
    if (!isEditorDirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isEditorDirty]);

  const urlParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const showSearchTab = useMemo(() => !urlParams.has("nosearch"), [urlParams]);
  const hiddenList = appConfig?.preferences.hiddenRelationships;
  const hiddenRelationships = useMemo(() => new Set(hiddenList ?? []), [hiddenList]);
  const resultColors = useMemo(() => toResultColors(urlParams.get("colors")), [urlParams]);
  const resultDisplay = useMemo(
    () => ({ hiddenRelationships, colors: resultColors }),
    [hiddenRelationships, resultColors],
  );
  const showLogging = useMemo(() => !urlParams.has("nologging"), [urlParams]);
  // ?repo=<name> opens a repository of the serving host, ?demo is the EntEdit repository;
  // both are for this session only: nothing is saved and no login is sent
  const linkedEndpointUrl = useMemo(() => {
    const repo = urlParams.get("repo");
    if (repo) {
      const url = getRepositoryEndpointUrl(repo);
      if (url) return url;
    }
    return urlParams.has("demo") ? getDefaultEndpointUrl() : null;
  }, [urlParams]);
  const langParam = useMemo(() => {
    const value = urlParams.get("lang");
    return isSupportedLanguage(value) ? value : null;
  }, [urlParams]);

  // Sync i18next language with app language selection
  useEffect(() => {
    if (appConfig?.language) {
      i18n.changeLanguage(appConfig.language);
    }
  }, [appConfig?.language, i18n]);

  // One-time mount-time bootstrap: read from localStorage and seed app state.
  /* eslint-disable react-hooks/set-state-in-effect -- mount initialization, not derived state */
  useEffect(() => {
    if (linkedEndpointUrl) {
      const savedConfig = loadConfiguration();
      setAppConfig({
        endpoint: { url: linkedEndpointUrl, username: "", password: "" },
        language: langParam ?? savedConfig?.language ?? "en",
        isConfigured: true,
        preferences: applyStyleOverride(
          savedConfig?.preferences ?? DEFAULT_PREFERENCES,
          window.location.search,
        ),
      });
      setShowWizard(false);
      setLoading(false);
      return;
    }

    const savedConfig = loadConfiguration();

    // ?style=classic|semantic overrides the stored preferences for this
    // session, so a teacher can hand out one link for a whole class.
    const withStyle = (loaded: AppConfiguration): AppConfiguration => ({
      ...loaded,
      language: langParam ?? loaded.language,
      preferences: applyStyleOverride(loaded.preferences, window.location.search),
    });

    if (savedConfig && savedConfig.isConfigured) {
      setAppConfig(withStyle(savedConfig));
      setShowWizard(false);
    } else {
      setAppConfig(withStyle(getDefaultConfiguration()));
      setShowWizard(true);
    }

    setLoading(false);
  }, [linkedEndpointUrl, langParam]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const handleConfigurationComplete = (
    config: SparqlEndpointConfig,
    language: string,
    preferences: CatalogingPreferences,
  ) => {
    // Save to localStorage
    saveConfiguration(config, language, preferences);

    // Update app state
    const newAppConfig: AppConfiguration = {
      endpoint: config,
      language,
      isConfigured: true,
      preferences,
    };

    setAppConfig(newAppConfig);
    setShowWizard(false);
  };

  const handleConfigChange = (
    newConfig: SparqlEndpointConfig,
    preferences: CatalogingPreferences,
  ) => {
    if (appConfig) {
      for (const change of [
        ...diffEndpoint(appConfig.endpoint, newConfig),
        ...diffPreferences(appConfig.preferences, preferences),
      ]) {
        logEvent({ type: "setting_changed", ...change });
      }
      setAppConfig({ ...appConfig, endpoint: newConfig, preferences });
      if (!linkedEndpointUrl) {
        // A language or style from the link (?lang=, ?style=) is for this session, so only
        // what the user changed here is stored on top of the stored settings
        const stored = loadConfiguration();
        saveConfiguration(
          newConfig,
          stored?.language ?? appConfig.language,
          stored
            ? mergeChangedPreferences(stored.preferences, appConfig.preferences, preferences)
            : preferences,
        );
      }
    }
  };

  const handleLanguageChange = (newLanguage: string) => {
    if (appConfig) {
      if (newLanguage !== appConfig.language) {
        logEvent({ type: "setting_changed", setting: "language", value: newLanguage });
      }
      const updatedConfig = {
        ...appConfig,
        language: newLanguage,
      };
      setAppConfig(updatedConfig);
      if (!linkedEndpointUrl) {
        saveConfiguration(appConfig.endpoint, newLanguage);
      }
    }
  };

  const handleResetConfiguration = () => {
    // Clear stored configuration
    clearConfiguration();
    
    // Reset to default state and show wizard
    setAppConfig(getDefaultConfiguration());
    setShowWizard(true);
  };

  // Show loading spinner while determining configuration state
  if (loading) {
    return (
      <QueryClientProvider client={queryClient}>
        <ThemeProvider theme={theme}>
          <CssBaseline />
          <Box
            sx={{
              minHeight: "100vh",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <CircularProgress size={40} sx={{ mb: 2 }} />
            <Typography variant="h6" color="text.secondary">
              {t("labels.loading")}
            </Typography>
          </Box>
        </ThemeProvider>
      </QueryClientProvider>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={theme}>
        <SnackbarProvider
          maxSnack={3}
          anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        >
          <CssBaseline />

          {/* Configuration Wizard - shown on first run or if config is invalid */}
          <Suspense fallback={null}>
            <ConfigurationWizard
              open={showWizard}
              onConfigurationComplete={handleConfigurationComplete}
              initialConfig={appConfig?.endpoint}
              initialLanguage={appConfig?.language}
            />
          </Suspense>

          {/* Main Application - only rendered when properly configured */}
          {appConfig?.isConfigured && !showWizard && (
            <Box
              sx={{
                minHeight: "100vh",
                display: "flex",
                flexDirection: "column",
              }}
            >
              <AppHeader
                config={appConfig.endpoint}
                onConfigChange={handleConfigChange}
                selectedLanguage={appConfig.language}
                onLanguageChange={handleLanguageChange}
                onResetConfiguration={handleResetConfiguration}
                showLogging={showLogging}
                preferences={appConfig.preferences}
                isDirty={isEditorDirty}
                onRefresh={handleRefresh}
              />
              <Box
                sx={{
                  maxWidth: 1536,
                  width: "100%",
                  mx: "auto",
                  px: { xs: 2, sm: 3, md: 4 },
                  flexGrow: 1,
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                <Box sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper" }}>
                  <Tabs
                    value={activeTab}
                    onChange={(_, newValue) => {
                      setActiveTab(newValue);
                      if (isRecording) {
                        logEvent({
                          type: "tab_switched",
                          tab: newValue === 0 ? "entityBrowser" : "search",
                        });
                      }
                    }}
                    aria-label="main navigation tabs"
                  >
                    <Tab label={t("tabs.entityBrowser")} />
                    {showSearchTab && <Tab label={t("tabs.search")} />}
                  </Tabs>
                </Box>

                <Box component="main" sx={{ py: 3, flexGrow: 1 }}>
                    {/* Kept mounted while hidden so switching to Search doesn't
                        discard unsaved edits or the selected class/entity. */}
                    <Box hidden={activeTab !== 0}>
                      <TabContent onError={() => setIsEditorDirty(false)}>
                      <EntityBrowser
                        config={appConfig.endpoint}
                        selectedLanguage={appConfig.language}
                        preferences={appConfig.preferences}
                        onEditingChange={setIsEditorDirty}
                        onRegisterSave={registerEditorSave}
                        onRegisterDiscard={registerEditorDiscard}
                      />
                      </TabContent>
                    </Box>
                    {activeTab === 1 && showSearchTab && (
                      <TabContent>
                      <ResultDisplayContext.Provider value={resultDisplay}>
                        <SearchInterface
                          config={appConfig.endpoint}
                          selectedLanguage={appConfig.language}
                          onOpenRelationships={() => setRelationshipsOpen(true)}
                        />
                      </ResultDisplayContext.Provider>
                      </TabContent>
                    )}
                </Box>
              </Box>
            </Box>
          )}

          {/* Opened from the note under the search filters: a change is stored at once */}
          {appConfig?.isConfigured && relationshipsOpen && (
            <RelationshipVisibilityDialog
              open
              onClose={() => setRelationshipsOpen(false)}
              config={appConfig.endpoint}
              language={appConfig.language}
              hidden={appConfig.preferences.hiddenRelationships}
              onChange={(hiddenRelationships) =>
                handleConfigChange(appConfig.endpoint, { ...appConfig.preferences, hiddenRelationships })
              }
            />
          )}

          {import.meta.env.DEV && <ReactQueryDevtools initialIsOpen={false} />}
        </SnackbarProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
