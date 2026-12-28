# Dueflow UI Redesign Brief — The Living Ledger

Source of truth: [Dueflow UI Redesign Brief.docx](file:///d:/DueFlow/docs/Dueflow%20UI%20Redesign%20Brief.docx)

## Design Tokens

| Token              | Landing & Dark Mode | App (Light Default) |
| :----------------- | :------------------ | :------------------ |
| Background         | `#14110E`           | `#F7F2E7`           |
| Surface            | `#1E1A15`           | `#FFFCF5`           |
| Text (ink)         | `#F1E9D8`           | `#1E1A16`           |
| Muted text         | `#A89E8C`           | `#6B6155`           |
| Ledger rule lines  | `#362F26`           | `#DDD3BF`           |
| Accent (marigold)  | `#E8A317`           | `#8A5A00`           |
| Received and safe  | `#8DBB76`           | `#2F6B45`           |
| Shortfall and risk | `#EF6A54`           | `#B3261E`           |

## Typography & Shape

- **Headlines:** Bricolage Grotesque
- **Body:** IBM Plex Sans
- **Money & Dates:** IBM Plex Mono (`tabular-nums`, human-readable dates like `3 Jan 2027`, INR `₹` formatting)
- **Shape:** Ruled rows and columns, `4px` corners (`rounded-[4px]`), minimal shadows, double underline under totals, margin rule beside ranked rows, outlined status stamps (`OVERDUE`, `PROMISED`, `RECEIVED`).
- **Strictly forbidden:** Blue/teal/purple gradients, glowing blobs, glass cards, fabricated testimonials, customer logos, or unverified accuracy claims.
