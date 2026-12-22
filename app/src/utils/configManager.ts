import type { SparqlEndpointConfig } from "../types/sparql";
import { SUPPORTED_LANGUAGES } from "./sparqlFragments";
import {
  DEFAULT_PREFERENCES,
  type CatalogingPreferences,
} from "./catalogingStyle";
import { DEFAULT_DATA_GRAPH, dataGraphOf } from "./dataGraph";
import { hiddenFromPartLevels, toHiddenRelationships } from "./relationshipFilter";

const CONFIG_STORAGE_KEY = "entEdit.config";
const CREDENTIALS_STORAGE_KEY = "entEdit.credentials";
const LANGUAGE_STORAGE_KEY = "entEdit.language";
const PREFERENCES_STORAGE_KEY = "entEdit.preferences";
const DEFAULT_LANGUAGE = "en";

/** Validate that a language value is one of the supported languages */
const validateLanguage = (language: string | null): string =>
  language && (SUPPORTED_LANGUAGES as readonly string[]).includes(language)
    ? language
    : DEFAULT_LANGUAGE;

export interface AppConfiguration {
  endpoint: SparqlEndpointConfig;
  language: string;
  isConfigured: boolean;
  preferences: CatalogingPreferences;
}

/**
 * Save configuration.
 * URL and language persist in localStorage across sessions.
 * Credentials (username/password) are stored in sessionStorage and
 * cleared automatically when the browser tab is closed.
 */
export const saveConfiguration = (
  config: SparqlEndpointConfig,
  language: string,
  preferences?: CatalogingPreferences,
): void => {
  try {
    // Persist non-sensitive settings in localStorage. The data graph is stored
    // only when it differs from the default, so a later change of the default
    // reaches everyone who never chose one.
    const dataGraph = dataGraphOf(config);
    localStorage.setItem(
      CONFIG_STORAGE_KEY,
      JSON.stringify(
        dataGraph === DEFAULT_DATA_GRAPH
          ? { url: config.url }
          : { url: config.url, dataGraph },
      ),
    );
    localStorage.setItem(LANGUAGE_STORAGE_KEY, validateLanguage(language));

    // Persist user preferences in localStorage
    if (preferences) {
      localStorage.setItem(
        PREFERENCES_STORAGE_KEY,
        JSON.stringify(preferences),
      );
    }

    // Store credentials in sessionStorage (cleared on tab close)
    if (config.username || config.password) {
      sessionStorage.setItem(
        CREDENTIALS_STORAGE_KEY,
        JSON.stringify({
          username: config.username || "",
          password: config.password || "",
        }),
      );
    } else {
      sessionStorage.removeItem(CREDENTIALS_STORAGE_KEY);
    }
  } catch (error) {
    console.warn("Failed to save configuration:", error);
  }
};

/**
 * Load configuration.
 * Merges the persisted URL from localStorage with credentials from sessionStorage.
 */
export const loadConfiguration = (): AppConfiguration | null => {
  try {
    const configStr = localStorage.getItem(CONFIG_STORAGE_KEY);
    const language = localStorage.getItem(LANGUAGE_STORAGE_KEY);

    if (!configStr) {
      return null;
    }

    const config = JSON.parse(configStr) as {
      url: string;
      username?: string;
      password?: string;
      dataGraph?: string;
    };

    // Validate that we have at least a URL
    if (!config.url) {
      return null;
    }

    // Migrate: if old localStorage config contains credentials, move them to
    // sessionStorage and strip them from localStorage
    if (config.username || config.password) {
      sessionStorage.setItem(
        CREDENTIALS_STORAGE_KEY,
        JSON.stringify({
          username: config.username || "",
          password: config.password || "",
        }),
      );
      localStorage.setItem(
        CONFIG_STORAGE_KEY,
        JSON.stringify(
          config.dataGraph
            ? { url: config.url, dataGraph: config.dataGraph }
            : { url: config.url },
        ),
      );
    }

    // Load credentials from sessionStorage
    let username = "";
    let password = "";
    const credentialsStr = sessionStorage.getItem(CREDENTIALS_STORAGE_KEY);
    if (credentialsStr) {
      const credentials = JSON.parse(credentialsStr) as {
        username: string;
        password: string;
      };
      username = credentials.username || "";
      password = credentials.password || "";
    }

    // Load cataloguing preferences, falling back to the defaults for anything
    // missing. `warnAutoUri`/`warnAutoLabel` are the pre-0.9 names of the two
    // "require" settings and are still honoured when they are all that is stored.
    let preferences = { ...DEFAULT_PREFERENCES };
    const preferencesStr = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (preferencesStr) {
      const stored = JSON.parse(preferencesStr) as Partial<CatalogingPreferences> & {
        partLevels?: unknown;
        warnAutoUri?: boolean;
        warnAutoLabel?: boolean;
      };
      preferences = {
        showIdentifier: stored.showIdentifier ?? DEFAULT_PREFERENCES.showIdentifier,
        showLabels: stored.showLabels ?? DEFAULT_PREFERENCES.showLabels,
        requireIdentifier:
          stored.requireIdentifier ??
          stored.warnAutoUri ??
          DEFAULT_PREFERENCES.requireIdentifier,
        requireLabel:
          stored.requireLabel ?? stored.warnAutoLabel ?? DEFAULT_PREFERENCES.requireLabel,
        showLanguageTags:
          stored.showLanguageTags ?? DEFAULT_PREFERENCES.showLanguageTags,
        showInferredMarks:
          stored.showInferredMarks ?? DEFAULT_PREFERENCES.showInferredMarks,
        showSortKeys: stored.showSortKeys ?? DEFAULT_PREFERENCES.showSortKeys,
        // The list replaced the earlier partLevels choice, which is converted
        hiddenRelationships:
          stored.hiddenRelationships !== undefined
            ? toHiddenRelationships(stored.hiddenRelationships)
            : hiddenFromPartLevels(stored.partLevels),
      };
    }

    return {
      endpoint: {
        url: config.url,
        username,
        password,
        // Only a usable setting is kept; anything else means the default.
        dataGraph:
          config.dataGraph && dataGraphOf(config) === config.dataGraph.trim()
            ? config.dataGraph.trim()
            : undefined,
      },
      language: validateLanguage(language),
      isConfigured: true,
      preferences,
    };
  } catch (error) {
    console.warn("Failed to load configuration:", error);
    return null;
  }
};

/**
 * Clear stored configuration
 */
export const clearConfiguration = (): void => {
  try {
    localStorage.removeItem(CONFIG_STORAGE_KEY);
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    localStorage.removeItem(PREFERENCES_STORAGE_KEY);
    sessionStorage.removeItem(CREDENTIALS_STORAGE_KEY);
  } catch (error) {
    console.warn("Failed to clear configuration:", error);
  }
};

/**
 * Check if the application is properly configured
 */
export const isConfigured = (): boolean => {
  const config = loadConfiguration();
  return config?.isConfigured === true && !!config.endpoint.url;
};

/**
 * Get default configuration for first-time setup
 */
/**
 * A repository id as GraphDB allows it. Only a plain name is accepted from a link
 * (`?repo=`), never an address, so a link can only point at the server that served
 * the app.
 */
const REPOSITORY_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/**
 * The endpoint of a repository on the server that served the app, or null when the
 * name is not a plain repository id.
 */
export const getRepositoryEndpointUrl = (name: string, origin?: string): string | null => {
  if (!REPOSITORY_NAME.test(name) || name.endsWith(".")) return null;
  let base = origin;
  if (base === undefined) {
    try {
      base = window.location.origin;
    } catch {
      base = "http://localhost";
    }
  }
  return `${base}/graphdb/repositories/${name}`;
};

/**
 * Default endpoint for the first run: the GraphDB proxied by the same server
 * that served the app. A hard-coded "http://localhost/..." is wrong as soon as
 * the app runs on another port or is opened from another machine.
 */
export const getDefaultEndpointUrl = (): string =>
  getRepositoryEndpointUrl("EntEdit") ?? "http://localhost/graphdb/repositories/EntEdit";

export const getDefaultConfiguration = (): AppConfiguration => {
  return {
    endpoint: {
      url: getDefaultEndpointUrl(),
      username: "",
      password: "",
    },
    language: "en",
    isConfigured: false,
    preferences: { ...DEFAULT_PREFERENCES },
  };
};
