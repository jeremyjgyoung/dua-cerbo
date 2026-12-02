# Dua Cerbo

A personal "second brain": to-dos and habits, calendar, journal, notes, saved media and tags,
joined by one search-and-add bar.

This is the frontend, a client-only app. Your data is stored in this browser, in a SQLite
database. There is no server, no sign-in and no sync yet.

## Run it

Needs Node 22.17 or newer and pnpm.

```sh
pnpm install
pnpm dev
```

## What works now

- **The bar.** Plain words search. `#` finds a tag. `@` finds a person. A slash command adds:
  `/to-do buy milk #grocery`, `/to-do call @sam tomorrow 12:30`, `/to-do stretch 10m every day`
  (a to-do that repeats is a habit), `/note`, `/journal`, `/event`, `/save`.
  For a to-do, `+name` puts it in a project and `> name` makes it a step of another to-do.
  `/grocery oat milk x2`, `/buy rain jacket $129 https://… by fri`, `/project`, `/checklist
surf day sat` (uses a checklist) and `/start a few words` (starts the timer on a to-do).
  `/track water the ferns every 3 days` adds a tracker, and `/log watered the ferns` or
  `/log nap 12:50 to 14:25` writes down one time of it.
  Shift+Enter saves plain text to the inbox. `⌘K` or `/` focuses the bar from anywhere.
- **Today.** To-dos, habits, the day's calendar, the journal entry, recent notes, one tag across
  all areas, and saved items. The alerts of your trackers that are due are on top.
- **Inbox.** Captures with no kind yet. Each has one suggestion, and you decide what it is.
- **Tasks.** Today, later this week, someday, and the selected to-do with its history.
  A to-do can have steps, three levels deep. It is done when its steps are, and ticking it
  ticks its open steps. A step shows on a day only when it has its own day.
- **Projects.** A named list of to-dos in sections. A to-do in a project shows on a day once
  it has one. A to-do with steps can become a project.
- **Checklists.** Lists that are used again and again. Using one makes a to-do with the things
  as its steps. A thing can be left out or added for one use, and each change asks whether it
  should go back to the checklist.
- **Grocery.** A list in the order of the store you are in (Whole Foods, Costco, your own
  order, or a store you add). A recipe is a note or saved item with the tag `recipe`, or pasted
  text: its ingredients are read, scaled, and put on the list.
- **To buy.** Clips with a price, a shop, a link and a day to buy by.
- **Trackers.** One area for the three things that are tracked over time: Habits, Time and
  Custom.
  - **Habits.** A five-week tracker. A skipped day keeps a streak; a missed day ends it.
    A habit is still a to-do that repeats.
  - **Time.** A timer on a to-do, as pomodoro blocks or a stopwatch. It shows above every
    screen while it is set, and the time tracked shows beside each estimate.
  - **Custom.** Anything you log each time it happens, such as a nap or a watered plant. A log
    is a moment, a span from a start to an end, or an amount. A tracker counts from the last
    log, not from the calendar. Its alerts come so long after the last log, while a span runs
    too long, or at a time of day, and they keep quiet hours. An alert shows on Today and, if
    you allow it, as a notification. Alerts work only while the app is open in a tab: an alert
    while it is closed needs a server, and that needs accounts.
- **Calendar.** Plan mode shows a week of events and the times given to to-dos. An event opens
  beside the week, where it can be changed or deleted. Activity mode shows when you made and
  changed things in the last 7 days, read from the change log.
- **Search.** The bar shows the first hits as you type. Enter opens every hit, by area.
- **Journal.** One entry for each day, written as a reflection. The app shows what happened that
  day (to-dos done, habits, events), so you do not have to list it.
- **Notes.** A Markdown editor. A note can hold to-dos (real to-dos, which also show in Tasks)
  and link to any other item.
- **Media.** Links, articles, videos and other media, with a status and your own notes.
- **Tags.** Every tag with its items in each area. A tag can be renamed, joined with another,
  or deleted.
- **People.** `@sam` in anything you add is a mention. Each person has a page that lists every
  item that mentions them. A mention is not a share: every item shows one label, "Private, only
  you", and the Shared screen lists what is shared (nothing, until accounts exist).
- **Sharing, as it is stored and shown.** A share is with one person. It is of one item, of an
  item with what is in it (a project with its steps), or of a whole space. The other side can
  edit or only read. It goes one of two ways: you share with a person, or a person shares with
  you. The label on an item, the Shared screen and the Spaces screen say all of this. No screen
  makes a share yet, and "read only" is not enforced yet: both need accounts.
- **Spaces.** You can keep more than one space, such as Personal and Work. Each has its own
  to-dos and habits, projects, checklists, grocery list, calendar, journal, notes, saved items,
  inbox and tags. The sidebar names the space that is open and opens another; the Spaces screen
  adds, renames and deletes them. People are the same in every space, and each space has its own
  Shared screen. The timer is one for all spaces: it goes on when you open another space.
- **Export.** Every item as a Markdown file in one zip, or the whole database as one file. With
  more than one space, each space is a folder in the zip.

Not built yet: photos in the journal, an installable offline app, accounts, sync and real
sharing, and moving an item from one space to another. Without a server the app cannot read a web page, so a
clip's name and price are typed, and a recipe's ingredients come from your own text.

## Commands

| Command                                 | What it does                                   |
| --------------------------------------- | ---------------------------------------------- |
| `pnpm dev`                              | Start the app for development                  |
| `pnpm build`                            | Build the static site into `build/`            |
| `pnpm check`                            | Type-check                                     |
| `pnpm lint`                             | Check formatting and lint                      |
| `pnpm test:unit --run --project server` | Data, parser and habit tests (in Node)         |
| `pnpm test:e2e`                         | Browser tests against the built app (Chromium) |

In development, `__duaCerbo.reset()` in the browser console deletes the stored data and loads the
sample data again.

## How it is put together

- `src/lib/design/kinds.ts`: the one registry of areas and kinds of item.
- `src/lib/db/`: SQLite in a web worker (`worker.ts`), the driver interface (`driver.ts`), the one
  write path (`tx.ts`), migrations, live queries (`live.svelte.ts`) and the sample data.
- `src/lib/data/`: the questions and changes for each area, and `markdown.ts`, which turns every
  kind of item into Markdown.
- Spaces: the table of items is `all_items`, and `items` is a view of it that holds only the
  space that is open (migration `0008_spaces.sql`). So a question that reads `items` stays in
  that space with no rule of its own, and only `src/lib/data/spaces.ts`, the export and the timer
  read `all_items`. Rows are written through `src/lib/db/tx.ts`, which puts a new item in the
  open space.
- `src/lib/bar/`: the bar's parser (`parse.ts`, a pure function) and its component.
- `src/lib/timer/`: the rules of the timer (`core.ts`, pure) and the timer on screen.
- `src/lib/grocery/`: store sections and the ingredient reader (pure).
- `design-reference/`: copies of the design artboards. The live designs are on the Claude canvas.

Only one browser tab can use the data at a time. A second tab offers to take over.
