import React, { useLayoutEffect, useRef, useState } from "react";
import { ListItemText, MenuItem, TextField, Typography } from "@mui/material";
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
 * An order's explanation, on one line or not at all: a line that does not fit
 * the menu (a longer translation, a larger font) is left out rather than
 * wrapped, so the menu stays a list of names with a short note under each.
 */
const HelpLine: React.FC<{ text: string }> = ({ text }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element) setFits(element.scrollWidth <= element.clientWidth);
  }, [text]);
  if (!fits) return null;
  return (
    <Typography
      ref={ref}
      component="span"
      variant="body2"
      color="text.secondary"
      noWrap
      sx={{ display: "block", fontSize: "0.75rem" }}
    >
      {text}
    </Typography>
  );
};

/**
 * "Sort by" menu above the results. Each order has a one-line note on what it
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
          MenuProps: { slotProps: { paper: { sx: { maxWidth: 340 } } } },
        },
      }}
    >
      {orders.map((order) => {
        const unavailable = order === "relevance" && !hasText;
        return (
          <MenuItem key={order} value={order} disabled={unavailable}>
            <ListItemText
              primary={t(`search.sort.${order}`)}
              secondary={
                <HelpLine
                  text={t(unavailable ? "search.sort.relevanceNeedsText" : `search.sort.${order}Help`)}
                />
              }
              slotProps={{ secondary: { component: "div" } }}
              sx={{ minWidth: 0 }}
            />
          </MenuItem>
        );
      })}
    </TextField>
  );
};

export default SearchSortMenu;
