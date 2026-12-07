---
name: Qwen computer assistant
description: A restrained system-theme chat workspace for a local computer assistant.
colors:
  accent: "#285e49"
  on-accent: "#fff"
  bg: "#fbfbf8"
  side: "#eeefea"
  surface: "#fff"
  text: "#222b27"
  muted: "#626f67"
  line: "#d6dcd5"
  hover: "#e1e7df"
  error: "#a92c32"
  error-bg: "#fff0ee"
  code: "#eef1ed"
  dark-accent: "#b2d9bd"
  dark-on-accent: "#182e1f"
  dark-bg: "#1c211e"
  dark-side: "#242b26"
  dark-surface: "#252c27"
  dark-text: "#edf2ed"
  dark-muted: "#adb8ae"
  dark-line: "#414d43"
  dark-hover: "#344236"
  dark-error: "#ffb6b3"
  dark-error-bg: "#42282a"
  dark-code: "#141b16"
typography:
  body:
    fontFamily: "Segoe UI, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 400
  login-heading:
    fontFamily: "Segoe UI, Arial, sans-serif"
    fontSize: "2rem"
    fontWeight: 600
    lineHeight: 1.17
    letterSpacing: "-.03em"
  welcome-heading:
    fontFamily: "Segoe UI, Arial, sans-serif"
    fontSize: "1.85rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-.025em"
  title:
    fontFamily: "Segoe UI, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
  message:
    fontFamily: "Segoe UI, Arial, sans-serif"
    fontSize: ".94rem"
    fontWeight: 400
    lineHeight: 1.65
  label:
    fontFamily: "Segoe UI, Arial, sans-serif"
    fontSize: ".75rem"
  code:
    fontFamily: "Consolas, monospace"
    fontSize: ".82rem"
    lineHeight: 1.7
rounded:
  control: "9px"
  compact: "8px"
  code: "10px"
  message: "12px"
  composer: "14px"
spacing:
  tight: "4px"
  small: "8px"
  control-gap: "12px"
  region: "24px"
  page: "38px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.control}"
    padding: "13px 20px"
  button-primary-compact:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.control}"
    padding: "9px 14px"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "9px 14px"
  login-input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "13px 14px"
  history-item:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.compact}"
    padding: "12px 13px"
  history-item-active:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.text}"
    rounded: "{rounded.compact}"
    padding: "12px 13px"
  composer:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.composer}"
    padding: "15px 17px 10px"
  user-message:
    backgroundColor: "{colors.side}"
    textColor: "{colors.text}"
    rounded: "{rounded.message}"
    padding: "13px 17px"
  tool-activity:
    textColor: "{colors.muted}"
    rounded: "{rounded.compact}"
    padding: "10px 13px"
---

# Design System: Qwen computer assistant

## Overview

This is an operating interface: a familiar conversation column, persistent model controls, a bottom composer, and a collapsible conversation history. The visual tone is quiet, readable, and utilitarian. A restrained green accent distinguishes action and running state from the neutral workspace.

The shipped implementation is the source of this record: `public/style.css`, `public/index.html`, and `public/app.js`. This refresh preserves the incumbent palette, type choices, rounded forms, and responsive model while recording their actual values. No creative north star, direction card, approved comp, or decision comp was supplied; those workflow choices are unavailable rather than inferred. The final desktop, phone, and actual panel captures in `.impeccable/review/` were opened as supporting evidence. The finish reviewer’s reported disposition is `ship`, scoped to all four listed material fixes being resolved.

**Key Characteristics:**

- System-preference light and dark palettes.
- A flat conversation workspace with softly rounded controls.
- Model state communicated through words and a small status dot.
- Conversation history and command activity remain inspectable.
- Restrained application typography rather than a separate display system.

## Colors

The palette combines warm, slightly green neutrals with a single green action family. The frontmatter records light values and their dark counterparts; the CSS switches the matching roles with `prefers-color-scheme: dark`.

### Primary

- **Action Green / Pale Action Green:** primary buttons, send control, Q mark, running dot, text selection, and focus feedback. The paired on-accent role supplies readable foregrounds in each theme.

### Neutral

- **Workspace Ground:** the main conversation background.
- **Sidebar Ground:** history, suggestions, and user-message fill.
- **Raised Surface:** input fields, composer, and new-chat control.
- **Foreground / Muted Foreground:** principal content and secondary labels.
- **Divider:** borders, secondary-button inset stroke, and scrollbar thumb.
- **Selected Ground:** active conversation and avatar fill.
- **Code Ground:** code blocks and expanded tool output.

### Semantic

- **Error Ink / Error Ground:** inline sign-in errors and the notice banner. Activity failure is also explicitly named in its summary.

**The Paired Theme Rule.** Apply semantic CSS roles together; foregrounds, backgrounds, borders, and action text switch as a complete theme.

**The State Has Words Rule.** A color or pulsing dot supplements an explicit status label; it never replaces that label.

## Typography

**Body Font:** Segoe UI, with Arial and sans-serif fallbacks. **Code Font:** Consolas, with a monospace fallback. There is no separate display face or prescribed display treatment.

The type is compact application UI: regular text for conversation and help, semibold for controls and local hierarchy. The base is 16px; fractional rem values are intentional and do not form a mathematical type scale.

### Hierarchy

- **Login heading:** the frontmatter login-heading role; its negative tracking and short line height support the two-line sign-in heading.
- **Welcome heading:** the welcome-heading role; reduces to 1.6rem at 800px and 1.55rem at 600px.
- **Workspace title:** the title role; reduces to .93rem at 600px.
- **Messages:** the message role, with generous line height and wrapping for long paths. The composer uses the same size with a 1.5 line height.
- **Secondary labels:** the label role is the lower functional size used by status, access, composer guidance, and account actions. Other labels range from .76rem through .88rem.
- **Code:** the code role with preserved whitespace and local horizontal overflow. Tool output reduces to .75rem.

## Layout

The app occupies the viewport (`100dvh`) and uses a two-column grid: a 254px sidebar and a flexible workspace. The workspace is a flex column; its header and composer do not shrink, while the conversation owns vertical scrolling. The sidebar navigation scrolls independently. The relevant flex regions have `min-height: 0`, and the workspace has `min-width: 0`.

The desktop header has a 94px minimum height and 38px horizontal padding. Conversation and composer wrappers share an 830px maximum width, including their padding. The welcome region is narrower at 780px. The login form is centered and capped at 370px.

The recurring spacing anchors are in the frontmatter, but the build does not enforce a strict 4px grid: control padding includes 9px, 13px, 14px, and 17px. Preserve those component values rather than rounding them into an invented scale.

At 800px and below, the sidebar reduces to 210px; header and composer horizontal padding reduce to 22px, model detail moves onto its own line, and suggestions become full-width. At 600px and below, the sidebar becomes a toggled 254px fixed drawer, positioned 81px from the top; the workspace fills the viewport. The header has an 81px minimum height and 16px horizontal padding, the composer uses 14px horizontal padding plus safe-area-aware bottom space, and start/stop controls remain in the header. At very narrow widths the header can grow as its contents wrap.

**The Persistent Controls Rule.** Keep model controls and the composer outside the conversation’s scrolling region.

## Elevation & Depth

Tonal surfaces and thin strokes provide most separation. There is no general card-shadow system. The composer has a faint ambient shadow; the open mobile history drawer has a stronger shadow to distinguish its overlay position. Secondary buttons use an inset one-pixel stroke, not a lifted silhouette.

### Shadow Vocabulary

- **Composer ambient:** `0 7px 25px rgba(30,50,35,.035)`.
- **Mobile drawer:** `12px 10px 40px rgba(0,0,0,.18)`.
- **Secondary control stroke:** `inset 0 0 0 1px var(--line)`.

**The Flat Workspace Rule.** Separate normal workspace regions through tone and borders; reserve ambient depth for the composer and overlay drawer already present.

## Shapes

Controls have gently rounded corners: standard buttons and fields use the control radius, history rows, tool disclosures, and send control use the compact radius, user messages use the message radius, and the composer uses the largest recorded radius. Code blocks use their own intermediate radius. The Q mark uses 13px corners at 46px square and 10px corners at 35px square. The account avatar and status dot are circles.

Icons are small inline stroked SVGs. The Q is a typographic identity mark, not a reusable glyph-icon convention.

## Components

### Buttons

Primary actions use the green/on-accent pair and semibold text. Compact model controls inherit primary styling but reduce padding and type size. Secondary controls have transparent fill and the inset divider stroke. Hover applies `brightness(.95)`; background and color transitions last .15s. Disabled controls use .45 opacity and a not-allowed cursor. Enabled keyboard-focused controls receive a three-pixel accent outline with a three-pixel offset.

### Inputs / Fields

Login inputs are full-width raised surfaces with a one-pixel divider border. The prompt is a borderless transparent textarea inside the composer. Its own outline is suppressed; composer focus is expressed by an accent-colored border. Textarea height grows with input up to 180px. The sign-in form uses a dedicated inline error region.

### Navigation

History rows use single-line ellipsis and expose their full title through the native title attribute. The active row changes both fill and text role. New chat is a raised-surface row with a small plus SVG. Mobile history visibility is controlled by the menu button and reflected in `aria-expanded`.

### Conversation

Assistant responses sit directly on the workspace. User text is right-aligned as a block with a rounded sidebar-tone fill; its internal text stays left-aligned. Speaker labels remain muted. Text wraps long paths; code blocks preserve whitespace, stay selectable, and scroll locally. The rendered text uses text nodes rather than interpreting response HTML.

### Tool Activity

Native details/summary disclosures present textual Running, Completed, or Failed state and the tool name. The bordered compact container opens to selectable input/output text. Expanded output is capped at 230px high and scrolls. Existing open disclosures and summary focus are preserved when message content updates.

### Composer and Model State

The composer remains anchored below conversation scrolling. Send is a 34px square accent control. During a task, Stop task replaces Send; task and model controls reflect loading, running, stopping, and stopped state. Suggestions populate the prompt without submitting it. Enter submits, while Shift + Enter inserts a line break and composition input is respected.

Loading and working dots use a one-second opacity pulse. Reduced-motion preference disables animation, transitions, and smooth scrolling.

## Do's and Don'ts

### Do:

- **Do** use semantic color roles with their complete light/dark pairs.
- **Do** keep model controls and the composer outside conversation scrolling.
- **Do** accompany status color with explicit words.
- **Do** preserve local overflow for code and long tool output.
- **Do** retain visible keyboard focus and reduced-motion behavior.

### Don't:

- **Don't** replace the incumbent palette or introduce a separate display style without an approved change.
- **Don't** convert flat assistant messages into decorative cards.
- **Don't** round the observed component padding into a claimed universal spacing grid.
- **Don't** infer a comp, direction contract, or creative metaphor from missing workflow metadata.

Not canonized or repaired: no additional visual defect was established by this documentation pass. Unavailable creative/workflow metadata is explicitly recorded; the reviewer’s fix-scoring result is not widened into a fresh whole-surface certification.
