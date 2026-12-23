import { useMemo, useState, type ReactNode } from "react";
import { cx } from "./cx";
import { TextInput } from "./form";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  sortValue?: (row: T) => string | number;
  numeric?: boolean;
}

interface DataTableProps<T> {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  // Text the search box matches against, usually the record name.
  searchText?: (row: T) => string;
  searchLabel?: string;
  emptyMessage?: string;
}

type SortState = { key: string; direction: "ascending" | "descending" } | null;

// Data table: visible caption, th scope, sortable headers with aria-sort, numeric columns right-aligned.
// Below 768px each row becomes a stacked card with the column name as a label on each value.
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  searchText,
  searchLabel = "Search this table",
  emptyMessage = "No records match this search.",
}: DataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortState>(null);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    let result = searchText && term ? rows.filter((row) => searchText(row).toLowerCase().includes(term)) : rows;
    if (sort) {
      const column = columns.find((item) => item.key === sort.key);
      if (column?.sortValue) {
        const getValue = column.sortValue;
        const factor = sort.direction === "ascending" ? 1 : -1;
        result = [...result].sort((a, b) => {
          const va = getValue(a);
          const vb = getValue(b);
          return (va > vb ? 1 : va < vb ? -1 : 0) * factor;
        });
      }
    }
    return result;
  }, [rows, query, searchText, sort, columns]);

  function toggleSort(key: string) {
    setSort((current) => {
      if (current?.key === key) {
        return { key, direction: current.direction === "ascending" ? "descending" : "ascending" };
      }
      return { key, direction: "ascending" };
    });
  }

  return (
    <div>
      {searchText && (
        <div className="erwin-table-tools">
          <TextInput
            label={searchLabel}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}
      <output className="erwin-helper" style={{ display: "block", marginBottom: "var(--space-2)" }}>
        Showing {visible.length} of {rows.length} records
      </output>
      <div className="erwin-table-wrap erwin-table-wrap--stack">
        <table className="erwin-table">
          <caption>{caption}</caption>
          <thead>
            <tr>
              {columns.map((column) => {
                const active = sort?.key === column.key ? sort.direction : "none";
                return (
                  <th
                    key={column.key}
                    scope="col"
                    className={cx(column.numeric && "is-numeric")}
                    aria-sort={column.sortValue ? active : undefined}
                  >
                    {column.sortValue ? (
                      <button type="button" className="erwin-sort-button" onClick={() => toggleSort(column.key)}>
                        {column.header}
                        <span aria-hidden="true">
                          {active === "ascending" ? "↑" : active === "descending" ? "↓" : "↕"}
                        </span>
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td className="erwin-table__empty" colSpan={columns.length}>
                  {emptyMessage}
                </td>
              </tr>
            )}
            {visible.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((column, index) =>
                  index === 0 ? (
                    <th key={column.key} scope="row" data-label={column.header} className={cx(column.numeric && "is-numeric")} style={{ fontWeight: 600 }}>
                      {column.cell(row)}
                    </th>
                  ) : (
                    <td key={column.key} data-label={column.header} className={cx(column.numeric && "is-numeric")}>
                      {column.cell(row)}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
