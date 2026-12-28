# Dueflow UI Redesign Brief — The Living Ledger (Ink & Signal)

Source of truth: [Dueflow UI Redesign Brief.docx](file:///d:/DueFlow/docs/Dueflow%20UI%20Redesign%20Brief.docx)

## Design Tokens (Ink & Signal)

| Token      | Dark      | Light     | Used for                              |
| :--------- | :-------- | :-------- | :------------------------------------ |
| Background | `#121110` | `#F4F3EF` | Page                                  |
| Surface    | `#1A1918` | `#FCFBF8` | Panels                                |
| Ink        | `#EDEBE6` | `#171614` | Text, primary buttons, median line    |
| Muted ink  | `#9C9890` | `#66625B` | Labels, good-case line                |
| Rule       | `#2E2C29` | `#DBD8D0` | Ledger lines                          |
| Marigold   | `#E8A317` | `#8A5A00` | Forecast range and "chase this"       |
| Green      | `#8DBB76` | `#2F6B45` | Money received, risk reduced          |
| Vermilion  | `#EF6A54` | `#B3261E` | Overdue, shortfall, below-buffer tail |

## Typography, Shape & Wording

- **Headlines:** Bricolage Grotesque
- **Body:** IBM Plex Sans
- **Money & Dates:** IBM Plex Mono (`tabular-nums`, dates like `3 Jan 2027` or `3 Jan`, negative money as `−₹26k`)
- **Shape:** Ruled rows and columns, `4px` corners (`rounded-[4px]`), minimal shadows, double underline under totals, margin rule beside ranked rows, outlined status stamps (`OVERDUE`, `PROMISED`, `RECEIVED`).
- **Monochrome UI:** Buttons and navigation stay monochrome (`#171614` / `#EDEBE6`). Colour appears only where it means something about money.
- **Wording:** "Based on N possible outcomes", "the Dueflow forecast", "Likely", "Falling below your buffer", customer name in chase callouts.
