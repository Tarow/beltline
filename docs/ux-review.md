# UX review

> Written before My world was dropped. The app now has two places, **Plans** (`#/plans`, or `#/shared/GROUP` with friends) and **Settings** (`#/settings`). A plan has Flowchart, Build list and Location, and a save can be shown behind it. The rest is kept as a record.

Tested in Chromium at 1440 × 900 and as a Pixel 7, with and without the server. The structure below is built. Before and after, with clicks: [desktop](ux/desktop.jpg), [phone](ux/phone.jpg).

## Quick plans and the world

|                 | Quick plan                             | My world                                                  |
| --------------- | -------------------------------------- | --------------------------------------------------------- |
| Is              | An idea, and all that some people need | A record of what stands or is decided. Optional           |
| Nodes           | Picked for you, they follow the pin    | Stay the same until you change them                       |
| Moving          | Drag the pin                           | Move first, then drag. The nodes stay                     |
| Needs more ore  | Picks more nodes                       | Says what is short, offers the nearest free nodes         |
| Other factories | Works around the nodes they have       | Nodes are not given out twice. To do says if two have one |

"Add to my world" leads from one to the other. It first shows what the plan takes, and swaps nodes that are taken by now. Where a miner was ticked, the node stays and the dialog says who else has it.

## Problems before, most confusing first

1. **Nothing says where you are.** World, factory and quick plan share one layout: a grey name button and three tabs. Only a small "‹ My world" marks a factory. On a phone even that is folded away, and the header shows products, not the name.
2. **Tabs change meaning in place.** Flowchart / Build list / Map becomes Map / Parts / To do. A factory's plan opens on the tab used last, so going from the world map into a plan can land on another, almost identical map.
3. **The only menu is hidden behind a name.** "Your plans" mixes worlds, factories, quick plans, backups and credits. The world is called "The whole map" there.
4. **Back leaves the app.** No view has an address. Reload forgets the tab: To do and the plan's map both came back as the default tab.
5. **A factory is split in two.** Its details are a panel on the world map, its plan is another screen. "Open the plan" and "‹ My world" jump between them.
6. **Turning a quick plan into a factory is a dead end.** Without a world there is no button for it. With one, it is an unlabelled pin in the list. The new factory is not on the map, and nothing says so. Doing it from the world can also drop you into the plan.
7. **The side panel keeps old content.** To do and Parts still show the last factory or line next to them. Share, Import and Draw a line disappear while a factory is open.
8. **One thing, many names.** See the table below. "Leave it as it stands" actually deletes the plan.
9. **Shared settings look local.** Alternate recipes and Belts and pipes sit in one plan but apply to all.
10. **Phone:** opened settings stay open and push the tabs off the screen, also in the next plan.

| Task                             | Clicks before, desktop / phone | Clicks now, both  | Where it went wrong                          |
| -------------------------------- | ------------------------------ | ----------------- | -------------------------------------------- |
| 1. Make a quick plan / find it   | 3 / 4, then 2 / 3              | 3, then 2         | Hidden behind the plan's name                |
| 2. Start a world, add a factory  | 4 / 5                          | 4                 | "Start my world" is inside "Your plans"      |
| 3. Import a save                 | 4 / 5                          | 4                 | Two names: "Start from", "Bring in"          |
| 4. World to factory plan, back   | 2 / 3                          | 2                 | Lands on a random tab                        |
| 5. Quick plan to factory         | 4 / 5, with a world 1 / 2      | 3, with a world 2 | Dead end, not on the map                     |
| 6. Parts from another factory    | 4 / 4                          | 4                 | Works, but "Choose where…" looks like a note |
| 7. Draw a train line, with cargo | 6 / 6                          | 6                 | "Train" only shows up after drawing          |
| 8. What to build, from a factory | 2 / 3                          | 2                 | To do is missing inside a factory            |
| 9. Share / join by link          | 2 / 2, then 1 / 1              | 2, then 1         | Pasting an invite is under "Open a plan"     |

Typing is not counted, picking a product or file is one click. Task 6 starts on the world map and includes closing the dialog. The gain is mostly fewer wrong turns, not fewer clicks.

## Screens before and now

```
BEFORE                                  NOW                             ADDRESS
[name ▾] Your plans (dialog)            Quick plans (list)              #/plans
 ├ The whole map                         └ a quick plan                 #/plans/ID/flowchart
 │   Map · Parts · To do                     Flowchart · Build list ·   …/list
 │   └ panel: list, factory or line          Location                   …/location
 ├ a factory's plan                     My world                        #/world
 │   Flowchart · Build list · Map        ├ Map                          #/world
 ├ other worlds                          ├ Parts                        #/world/parts
 ├ a quick plan                          ├ To do                        #/world/todo
 │   Flowchart · Build list · Map        ├ a line                       #/world/line/ID
 └ new, open, backups, credits           └ a factory: Overview          #/world/factory/ID
14 different dialogs                         Flowchart · Build list     …/flowchart, /list
                                        Settings                        #/settings
```

- A shared world uses `#/shared/ID/…` in place of `#/world/…`. The ID alone lets nobody in.
- The old `…/location` of a factory opens its Overview.
- `#plan=` and `#join=` links keep working. The bare address opens where you were last.
- Back also closes an open dialog or part. An address that is gone says so and links to Quick plans and My world.

## Sketches

```
DESKTOP, a factory                                         PHONE, the same
┌────────────────────────────────────────────────────┐    ┌───────────────────────┐
│ Quick plans  [My world]  Settings           (A)(B) │    │ ‹ My world            │
├────────────────────────────────────────────────────┤    │ Steel works    ↶ ↷  ⋯ │
│ My world › Steel works                     ↶ ↷  ⋯  │    │ Overview Flowchart …  │
│ Overview · Flowchart · Build list                  │    ├───────────────────────┤
├───────────────┬────────────────────────────────────┤    │ 60 Steel Beam       ▾ │
│ What to make  │                                    │    │                       │
│ How to make it│             flowchart              │    │       flowchart       │
│ Totals        │                                    │    ├───────────────────────┤
└───────────────┴────────────────────────────────────┘    │ Plans  World  Settings│
                                                          └───────────────────────┘
WORLD                              QUICK PLANS                     EMPTY WORLD
┌──────────────────────────────┐   ┌──────────────────────────┐   ┌───────────────────┐
│ My world ▾     ↶ ↷  Share  ⋯ │   │ Quick plans              │   │ My world          │
│ Map · Parts · To do          │   │ [+ New quick plan]       │   │ Keep track of what│
├──────────────┬───────────────┤   │ Open a link or file      │   │ you have built.   │
│[Add factory] │               │   ├──────────────────────────┤   │ [Start my world]  │
│ Draw a line  │     map       │   │ Computer               ⋯ │   │ Import a save     │
│ Factories    │               │   │ Motor                  ⋯ │   └───────────────────┘
│ Lines        │               │   └──────────────────────────┘
└──────────────┴───────────────┘   ▾ other worlds, join with a link (server build only)
```

## Names

| Use                   | Instead of                                          |
| --------------------- | --------------------------------------------------- |
| My world, or its name | The whole map, All factories                        |
| Factory               | "plan" or "deleted plan", where a factory is meant  |
| Quick plan            | Plan, New plan                                      |
| Location              | Map, in a quick plan                                |
| Import a save         | Bring in a save, Start from a save                  |
| Open a link or file   | Open a plan                                         |
| Remove the plan       | Leave it as it stands                               |
| Save a backup         | Save all plans to a file, Save everything to a file |

## Where every feature ends up

| Place                | Features                                                                                                                                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| World, Map           | Add and place factories, lines, factory list, which nodes are free, planned or mined                                                                                                                                                                          |
| World, Parts         | Totals, search, factories behind a part, nodes of an ore and Show on the map, Running now / All plans built                                                                                                                                                   |
| World, To do         | Tasks, taking on tasks, parts to carry, shortages, node clashes, overloaded lines                                                                                                                                                                             |
| World, ▾ and ⋯       | ▾ other worlds, join. ⋯ import a save, also to update, history, leave or delete                                                                                                                                                                               |
| World, Share         | Share, invite link, new link, names, who is here, go there. Faces stay in the top bar                                                                                                                                                                         |
| Factory, Overview    | Name, Move, makes, needs, suppliers, goes to, distances, raw materials with their nodes, miners, speed, make the most of the nodes, what stands (without a plan), notes, plan it, suggested places. ⋯ share the plan, copy as quick plan, remove plan, delete |
| Line                 | Name, cargo, vehicle, round trip, belts, draw again, delete                                                                                                                                                                                                   |
| Flowchart            | Products, ways to make it, raw materials you have, left over, power, moving cards, zoom. Part details: recipes, machines, suppliers, built                                                                                                                    |
| Build list           | Ticks, parts to carry                                                                                                                                                                                                                                         |
| Location             | Quick plans only: suggested spots, nodes, miners, speed, make the most of the nodes, connected factories, other ores                                                                                                                                          |
| Quick plans          | New, open. ⋯ add to my world (a button on the plan once there is a world), rename, copy, delete. Undo. A plan from a link opens here with Keep a copy                                                                                                         |
| Settings             | Alternate recipes, compare a hard drive, belts and pipes, light / dark, save a backup, automatic backup, credits, licenses. The first three stay linked from plans                                                                                            |
| Still dialogs        | Product picker, recipes, hard drive, belts and pipes, raw materials, power, suppliers, share, join, history, import, open, add to my world, delete                                                                                                            |
| Full screen, no tabs | Checking an imported save, looking at an earlier world. Both keep the main navigation and one clear way out                                                                                                                                                   |

## Build order

1. Addresses, back and reload. 2. Main navigation and "My world › Steel works". 3. Quick plans and Settings pages, removing "Your plans". 4. Factory as one screen with Overview. 5. World menus, empty screens, quick plan to factory. 6. Names, phone fixes, final comparison.
