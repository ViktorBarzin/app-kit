# Feature Specification: Component library

**Feature Branch**: `wizard/shared-ui`

**Created**: 2026-12-28

**Status**: Built (0.1, 2026-12-29); 0.2 in progress

**Input**: User description: "@viktorbarzin/ui, a shared component library in app-stack used by every first-party app on the default stack, so no app chooses a design and fixes reach all apps." Decisions settled in a grilling session with Viktor on 2026-12-28; terms are defined in `GLOSSARY.md`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A new app needs no design decisions (Priority: P1)

Someone builds a new app from the **App template**. The app already has the **App shell**, the **Theme** with light and dark modes, and the **Page patterns** for its dashboard, list and detail, settings and account pages. They fill the page patterns with their own data and never choose colours, fonts, spacing or layout.

**Why this priority**: This is the reason for the library: no app starts a design from nothing.

**Independent Test**: Create an app from the App template, add one list-and-detail page and one settings page with their own data, and check that both render in light and dark, at desktop and phone width, with no styling code written in the app.

**Acceptance Scenarios**:

1. **Given** a new app from the App template, **When** it is opened on a desktop, **Then** it shows the App shell with a sidebar holding the app's navigation items.
2. **Given** the same app, **When** it is opened on a phone, **Then** it shows the same navigation items as a bottom tab bar, and the first screen drawn already has the phone layout.
3. **Given** a page built from a Page pattern, **When** its data is empty, **Then** it shows the library's empty state rather than a blank area.

---

### User Story 2 - A fix reaches every app (Priority: P1)

A Component has a fault, for example a dialog that cannot be closed with the keyboard. It is fixed once in the Component library and released. Every app gets the fix through its normal dependency updates, with no change written in any app.

**Why this priority**: Today each app carries its own copy of each component, so a fix in one never reaches the others.

**Independent Test**: Change one Component in the library, release it, update one app's dependency, and see the change in that app without editing the app's own code.

**Acceptance Scenarios**:

1. **Given** an app that uses a library Component, **When** the library releases a fix and the app's dependency is updated, **Then** the app shows the fix with no change to its own code.
2. **Given** an app that tries to keep its own copy of a library Component, **When** its checks run, **Then** they fail and name the library Component to use instead.
3. **Given** a change to the library that alters how any Page pattern looks, **When** the library's checks run, **Then** they show the visual difference, which must be accepted before the release.

---

### User Story 3 - An app keeps its own look (Priority: P2)

An app with a look of its own, such as a dark amber dance app or an iOS-style to-do app, uses the shared Components, App shell and Page patterns but sets its own colours, font and corner radius. It still behaves like every other app.

**Why this priority**: Several existing apps have a look their people rely on; sharing must not erase it.

**Independent Test**: Override the theme's colours and font in one app and check that every Component and Page pattern in that app uses them, in light and dark.

**Acceptance Scenarios**:

1. **Given** an app that overrides any Theme colour, **When** any Component or Page pattern is shown, **Then** it uses the app's colour.
2. **Given** an app whose markup names a fixed colour instead of a Theme colour, **When** its checks run, **Then** they fail and point at the line.

---

### User Story 4 - Light, dark or device (Priority: P2)

A person using any app sees it in the mode their device is set to. In the app they can choose light, dark or "same as device", and the app remembers the choice. Toasts and dialogs follow the same mode.

**Why this priority**: Five different dark-mode mechanisms exist today, and some apps have none.

**Independent Test**: Open an app with the device in dark mode, switch the app to light, reload, and check that the whole app, its toasts included, stays light.

**Acceptance Scenarios**:

1. **Given** a device in dark mode and no choice made in the app, **When** the app opens, **Then** it is dark from the first frame, with no flash of light.
2. **Given** a person who chose light in the app, **When** they reload or come back later, **Then** the app is light, whatever the device setting.
3. **Given** an app in dark mode, **When** a toast appears, **Then** the toast is dark.

---

### User Story 5 - Every existing app moves to the library (Priority: P3)

All existing apps on the default stack, except the shop tatkovagradina, are moved to the Component library in the first version. Custom headers are replaced by the App shell, fixed colours in markup become Theme colours, and apps with their own look keep it through Theme overrides. Each move is checked on the app's live site, and Viktor reviews one gallery of before and after screenshots.

**Why this priority**: The library pays off only when the apps use it; it can be released and proven on the App template first.

**Independent Test**: For one moved app, open its live site at desktop and phone width in light and dark and compare it with the screenshots taken before the move.

**Acceptance Scenarios**:

1. **Given** a moved app, **When** its live site is opened, **Then** its pages use library Components and, where listed below, the App shell, and it has no local copy of a library Component.
2. **Given** tatkovagradina, **When** the move is done, **Then** it is unchanged and its owner has issues describing how to adopt the library.
3. **Given** the move is finished, **When** Viktor opens the gallery, **Then** it shows each moved app before and after, at desktop and phone width, in light and dark.

### Edge Cases

- An app needs a Component the library does not have: it writes its own for its domain, or the Component is added to the library; it never copies and edits a library Component.
- A page loads on a phone over a slow connection: the first frame already has the phone layout and the right colour mode, with no jump.
- A toast appears on a phone while the tab bar is showing: the toast sits above the tab bar and covers none of it.
- An app overrides its colours so that text no longer meets contrast: the library's defaults pass, and the app's own checks report the failing pair.
- A person has scripts or storage blocked: the app follows the device mode and works without remembering a choice.
- An app outside the automatic update flow (realestate-crawler): it receives library updates when someone updates it by hand.

## Requirements *(mandatory)*

### Functional Requirements

**Library**

- **library.stock-components**: The Component library MUST provide the stock shadcn components on Base UI primitives, unchanged except for the fixes this spec lists.
- **library.is-a-dependency**: Apps MUST use the Component library as a dependency, so a released change reaches an app through a dependency update and no file copy.
- **library.no-router-import**: The Component library MUST NOT depend on the app's router or server framework; Page patterns and the App shell MUST take the app's link component and data as inputs.
- **library.visual-checks**: Every Page pattern MUST be checked by screenshot in light and dark at desktop (1280 px) and phone (390 px) width before each release, and a visual difference MUST be accepted before it ships.
- **library.form-controls**: The Component library MUST provide a native select, a slider, a toggle group, a progress bar, a popover and a radio group as stock shadcn Components.
- **library.phone-controls**: On phones every button and form control MUST be at least 44 px tall (a listed fix to the stock Components).
- **library.overlay-fits**: A dialog, alert dialog or sheet taller than the screen MUST scroll inside the screen, so its close and action buttons stay reachable (a listed fix).
- **library.toggle-shows-choice**: A pressed toggle, in a toggle group or alone, MUST look filled like a primary button in light and dark, and hovering an unpressed toggle MUST NOT make it look pressed (a listed fix).
- **library.titles-are-headings**: Card and empty-state titles MUST be headings, so a screen reader lists them (a listed fix).

**Theme**

- **theme.default-neutral**: The default Theme MUST be shadcn's neutral base grey with the Geist font.
- **theme.font-self-hosted**: The default font MUST be served from the app itself, with no request to a third-party font service.
- **theme.overridable**: An app MUST be able to override any Theme colour, the font and the corner radius, and every Component and Page pattern MUST use the override.
- **theme.contrast-defaults**: The default Theme's text colours MUST meet WCAG AA contrast on their backgrounds in light and dark.

**Colour mode**

- **mode.follows-device**: Every app MUST follow the device's light or dark setting by default.
- **mode.person-choice**: A person MUST be able to choose light, dark or device in an app, and the app MUST remember the choice for that app.
- **mode.no-flash**: The first frame of every page MUST already be in the chosen mode.
- **mode.toasts-follow**: Toasts, dialogs and every other overlay MUST use the app's current mode.

**App shell**

- **shell.sidebar-desktop**: On desktop the App shell MUST show the app's navigation items in a sidebar that can be collapsed.
- **shell.tabbar-phone**: On phones the App shell MUST show the same navigation items as a bottom tab bar, clear of the phone's home indicator.
- **shell.one-nav-list**: The sidebar and the tab bar MUST be drawn from one list of navigation items the app provides.
- **shell.phone-tab-marks-page**: On a page whose navigation item stays out of the tab bar, the sidebar MUST mark that item and the tab bar MUST mark the one tab the app names for it, so each view marks exactly one current item.
- **shell.no-layout-flash**: The first frame on any device MUST already have that device's layout.
- **shell.toast-clears-tabbar**: On phones a toast MUST appear above the tab bar and cover none of it.
- **shell.more-tab**: When an app has more phone navigation items than the tab bar holds, or a sidebar footer, the tab bar MUST end with a More tab that opens a sheet with the other phone items and the footer, and the More tab MUST be marked when one of those items is current.
- **shell.phone-menu-closes**: A sheet opened from the App shell MUST close when a person follows a link in it.
- **shell.safe-areas**: The App shell MUST keep its content clear of the phone's notch and home indicator, and a page shorter than the screen MUST NOT scroll.
- **shell.no-sideways-scroll**: Nothing inside the App shell, the page header included, MUST widen the page past the screen.

**Page patterns**

- **pattern.dashboard**: The library MUST provide a dashboard Page pattern with stat cards, a chart, and a table that sorts, pages and shows status badges.
- **pattern.list-detail**: The library MUST provide a list-and-detail Page pattern with a filterable list and a detail pane; on phones the detail MUST be its own screen with a way back.
- **pattern.settings**: The library MUST provide a settings Page pattern with grouped sections, a save action that confirms with a toast, and a delete area that asks for confirmation.
- **pattern.account**: The library MUST provide account Page patterns for the sign-in landing, request access, waiting for approval, an empty state and a not-found page.
- **pattern.phone-targets**: Every interactive element in the App shell and Page patterns MUST be at least 44 px tall on phones.

**Guards in apps**

- **guard.no-local-copies**: An app's checks MUST fail when the app holds its own copy of a library Component.
- **guard.no-raw-colours**: An app's checks MUST fail when its markup names a fixed colour instead of a Theme colour, except in a file that states why the Theme cannot reach it.

**Adoption**

- **adopt.template**: The App template MUST use the Component library, the App shell and the Page patterns, with no local copies of Components.
- **adopt.existing-apps**: bite-to-watch, fleet-boot, infra-map, trip-reel, wifi, basket, datenight, salsa, ha-fleet-manager, cloud, jobs, tasks, wealth and realestate-crawler MUST use the Component library in the first version. (alexa-assistant was retired on 2026-12-28 before its move.)
- **adopt.shared-shell**: jobs, datenight, basket, trip-reel, wealth, realestate-crawler and the cloud console MUST replace their own header and navigation with the App shell.
- **adopt.own-looks**: salsa, tasks, cloud and realestate-crawler MUST keep their current look through Theme overrides.
- **adopt.raw-colours-converted**: Every fixed colour in a moved app's markup MUST be converted to a Theme colour.
- **adopt.tatkovagradina-excluded**: tatkovagradina MUST NOT be changed; its owner MUST receive issues assigned to him that describe the adoption.
- **adopt.verified-live**: Each moved app MUST be checked on its live site, and a gallery MUST show each app before and after, at desktop and phone width, in light and dark.
- **adopt.no-workarounds**: Once the library carries a fix, no app MUST keep its own code that works around the gap the fix closes.

### Key Entities

- **Component library**: the shared Components, App shell, Page patterns and Theme, released as one versioned package.
- **Theme**: the named colours, font and radius; has a light and a dark set; an app may override any value.
- **Navigation item**: a label, an icon and a destination, provided by the app; one list feeds both the sidebar and the tab bar.
- **Page pattern**: a full-screen arrangement filled with an app's data and links.
- **Colour mode choice**: light, dark or device, remembered per person per app.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **outcome.new-app-no-styling**: A new app built from the App template ships its first dashboard, list-and-detail and settings pages with zero lines of its own styling.
- **outcome.one-fix-all-apps**: A fix to one Component reaches all 15 moved apps through dependency updates, with no app-specific change.
- **outcome.no-local-copies**: After the move, 0 of the 15 apps hold a copy of a library Component (today: 16 apps hold copies).
- **outcome.no-raw-colours**: After the move, 0 fixed colours remain in the markup of the 15 apps (today: about 230 across them).
- **outcome.one-mode-mechanism**: All 15 apps and the App template use one colour-mode mechanism (today: 5 mechanisms, and one app with no dark mode).
- **outcome.no-first-frame-jump**: On every moved app, the first frame on a phone and on a desktop already has the right layout and colour mode.

## Assumptions

- Library updates reach apps through the existing automatic dependency updates for `@viktorbarzin/*` packages; realestate-crawler is outside that flow and is updated by hand.
- The library is public like the other `@viktorbarzin/*` packages and follows app-stack's package rules.
- Charts and data tables are offered so that apps which do not use them do not pay for them in page weight.
- tatkovagradina is owned and developed by Ivan; adopting the library there is his decision.
- Viktor reviews the moved apps through one gallery at the end, not one approval per app.
