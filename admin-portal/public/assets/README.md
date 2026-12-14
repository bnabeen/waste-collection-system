# Original Figma assets

Downloaded without modification from the user-supplied Figma file `dM570xMu2qJyM4H5cAoNGx`. Runtime references are local. SVG source content is not inlined, recolored or redrawn.

| Files | Design slot | Intrinsic dimensions |
| --- | --- | --- |
| `imgIconBrandActive.svg` | Sidebar brand, `6:143` | 24 × 24 |
| `imgIconOverview{Active,Default}.svg` | Overview navigation | 24 × 24 |
| `imgIconReports{Active,Default}.svg` | Reports navigation | 24 × 24 |
| `imgIconCollections{Active,Default}.svg` | Collections navigation | 24 × 24 |
| `imgIconRoutes{Active,Default}.svg` | Routes navigation | 24 × 24 |
| `imgIconUsers{Active,Default}.svg` | Users navigation | 24 × 24 |
| `imgIconAnalytics{Active,Default}.svg` | Analytics navigation | 24 × 24 |
| `imgIconSettings{Active,Default}.svg` | Settings navigation | 24 × 24 |

Navigation icons are always 24 × 24.

`src/App.tsx` renders the brand and active/default navigation assets. Browser tests visit every page, check every visible image loads locally, and verify desktop rendered dimensions against intrinsic dimensions. The 15 icon files are non-empty local SVGs. The illustrative route map from Figma was removed with the demo data on 2026-12-14; live maps use OpenStreetMap tiles (`src/streetMap.tsx`).
