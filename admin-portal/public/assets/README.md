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
| `imgIllustrativeMap.svg` | Map background, `1:1119` | 350 × 196 |
| `imgGroup.svg` | Map area blocks, `1:1121`, at (8,8) | 334 × 176 |
| `imgGroup1.svg` | Map roads, `1:1124`, at (-11,-16) | 372.001 × 222.002 |
| `imgVector.svg` | Route polyline, `1:1129`, at (37.5,69.5) | 255.001 × 53 |
| `imgGroup2.svg` | Stop markers, `1:1130`, at (28.5,60.5) | 273 × 71 |

The map has two HTML text labels positioned as in Figma. It clips overflowing SVG road layers within the original 350 × 196 slot. Root SVG dimensions are preserved through matching image attributes. Narrow mobile cards crop the map viewport rather than stretch the SVGs. Navigation icons are always 24 × 24.

`src/App.tsx` renders the brand and active/default navigation assets; `RouteMap` in `src/components.tsx` renders all five map layers. Browser tests visit every page, check every visible image loads locally, and verify desktop rendered dimensions against intrinsic dimensions. The 15 icon files and 5 map layers are non-empty local SVGs.
