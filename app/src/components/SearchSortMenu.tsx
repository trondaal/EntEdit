import React from "react";
import { ListItemText, MenuItem, TextField } from "@mui/material";
import { useTranslation } from "react-i18next";
import type { SortOrder } from "../utils/searchSort";

interface SearchSortMenuProps {
  /** Orders offered by the tab's index, in menu order */
  orders: readonly SortOrder[];
  /** The order the results are shown in (`effectiveSortOrder`) */
  value: SortOrder;
  /** Whether there are search words to rank by; without, best match is not offered */
  hasText: boolean;
  onChange: (order: SortOrder) => void;
}

/**
 * "Sort by" menu above the results. Each order says in its own line what it
 * does, so that best match is explained where it is chosen. Without search
 * words best match is shown but cannot be chosen, with the reason.
 */
const SearchSortMenu: React.FC<SearchSortMenuProps> = ({ orders, value, hasText, onChange }) => {
  const { t } = useTranslation();
  return (
    <TextField
      select
      size="small"
      label={t("search.sortBy")}
      value={value}
      onChange={(e) => onChange(e.target.value as SortOrder)}
      sx={{ minWidth: 170 }}
      slotProps={{
        select: {
          // The closed field shows the order's name only, not its explanation
          renderValue: (selected) => t(`search.sort.${selected as SortOrder}`),
          MenuProps: { slotProps: { paper: { sx: { maxWidth: 380 } } } },
        },
      }}
    >
      {orders.map((order) => {
        const unavailable = order === "relevance" && !hasText;
        return (
          <MenuItem key={order} value={order} disabled={unavailable} sx={{ whiteSpace: "normal" }}>
            <ListItemText
              primary={t(`search.sort.${order}`)}
              secondary={t(unavailable ? "search.sort.relevanceNeedsText" : `search.sort.${order}Help`)}
              slotProps={{ secondary: { sx: { fontSize: "0.75rem" } } }}
            />
          </MenuItem>
        );
      })}
    </TextField>
  );
};

export default SearchSortMenu;
