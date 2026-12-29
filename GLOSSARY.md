# app-stack

The shared packages and the starting point for every first-party web app on the
default stack.

## Language

**App template**:
The starter app that every new app is copied from once, at creation.
_Avoid_: template (alone), starter, boilerplate

**Component library**:
The shared set of interface parts, **App shell** and **Page patterns** that every
app uses as a dependency, so a fix reaches all apps.
_Avoid_: design system, UI kit

**Component**:
One reusable interface part from the **Component library**, such as a button, a
dialog or a table.
_Avoid_: widget, control

**App shell**:
The frame around every page of an app: its navigation on desktop and its tab bar
on a phone.
_Avoid_: layout, chrome, frame

**Page pattern**:
A ready full-screen arrangement of **Components** inside the **App shell**, which
an app fills with its own data.
_Avoid_: template, layout, screen, block

**Theme**:
The colours, fonts and corner radius that give the **Component library** its look.
An app may override any of its colours.
_Avoid_: skin, style
