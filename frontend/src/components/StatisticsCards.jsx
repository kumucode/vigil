import React from "react";

/**
 * StatisticsCards — the five status counters above the dashboard.
 *
 * Each card doubles as a status filter: clicking one sets the active filter
 * (clicking the active one again clears it). The active card is outlined in
 * its own status colour.
 *
 * All colours come from C.statusMap, the single source of truth shared with
 * ApplicationCard and the compact table.
 */
export default function StatisticsCards({ apps, C, filterStatus, onFilter }) {
  const count = status => apps.filter(a => a.status === status).length;
  const S = C.statusMap;

  const cards = [
    { label: "Total",      value: apps.length,         color: C.accentText,       filter: "all"        },
    { label: "Outdated",   value: count("outdated"),   color: S.outdated.fg,      filter: "outdated"   },
    { label: "Up to date", value: count("up-to-date"), color: S["up-to-date"].fg, filter: "up-to-date" },
    { label: "Unknown",    value: count("unknown"),    color: S.unknown.fg,       filter: "unknown"    },
    { label: "Errors",     value: count("error"),      color: S.error.fg,         filter: "error"      },
  ];

  return (
    <div className="stats" role="group" aria-label="Status summary">
      {cards.map(c => {
        const active = filterStatus === c.filter;
        return (
          <button type="button" key={c.label}
            className={`sc${active ? " on" : ""}`}
            style={{ "--sc-color": c.color }}
            aria-pressed={active}
            title={c.filter === "all" ? "Show all apps" : `Show only: ${c.label}`}
            onClick={() => onFilter(active ? "all" : c.filter)}>
            <span className="sv" style={{ color: c.color }}>{c.value}</span>
            <span className="sl">{c.label}</span>
          </button>
        );
      })}
    </div>
  );
}
