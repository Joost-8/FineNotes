# Changelog

All notable changes to FineNotes (called GoodObsidian until 0.10.0) are
documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/); versions follow
[semver](https://semver.org/). The GitHub Release notes for each tag are
extracted from the matching section of this file by `release.yml`.

## [Unreleased]

### Fixed

- **Beautify checks the word that lands on the page.** FineNotes now reads each written word back from its finished strokes, as it reads your own pages. A word that reads wrong, or that has a letter FineNotes is not sure of, is written again, a few times at most; if that does not help, your own ink stays. Typed text turned into your handwriting keeps the best try.
- **Beautified lines read back better.** New strokes get a pen's timing and keep their place in the line, so search and Copy as text read fewer letters wrong in them.

## [3.3.1] - 2026-12-31

A few quick fixes and quality-of-life updates.

### Changed

- **Shapes move with their content again** (#643). Pick up a closed shape and what is written inside it goes along, handwriting and text boxes: when you move, resize, turn, copy, duplicate or delete it. To move or delete only the outline, as since 3.2.0, tap the lasso again and switch off Shapes move with their content.

### Fixed

- **A pen on a Windows pen display writes in a Handwrite here block instead of scrolling the note** (#644). A downward stroke broke off and the note moved under it. Fingers still scroll the note over the block.
- **An empty file named like a notebook can be written in** (#645). A new note you name `Notes.notebook`, in Obsidian or another plugin, opened as a blank page that stayed read-only for good. It now opens as a new notebook, after a moment's check that no ink is still on its way; one already stuck this way does too. A notebook with any sign of missing ink still stays read-only.

## [3.3.0] - 2026-12-30

### Added

- **Your last notebooks in a new tab.** Obsidian's + shows the five you used last, under Notebooks; a tick marks one that is open already, and a tap goes to its tab.
- **Colour the rows and columns of a table** (discussion #612). While you type in a table, the paint bucket on its bar gives the cell's row or column a soft colour, the header row too, or takes it away again. Where a coloured row crosses a coloured column, the row's colour shows.
- **Periwinkle**, a new palette in Settings › Look: between sky blue and lilac, for light and dark.
- **Suggest name** on the card of a notebook you just imported: the AI looks at its first pages and suggests a name and a folder. The card says what is sent, and where. Nothing changes until you tap the tick, and Undo takes it back.
- **Put in order**, in the menu of a notebook or a folder on Home: the AI suggests better names, folders and page titles, and you say yes or no to each one. Undo takes back what it did, for the last ten times and until Obsidian restarts.
- **What's in here?**, in a folder's menu on Home: Ask AI gives an overview of the notebooks in it, by subject, with the pages to open. It reads that folder and nothing else.
- **Ask AI marks the exact word.** Asked to check your work, it underlines the wrong word or number itself, with a short comment beside it that covers no writing, instead of a rough spot on the page.
- **Ask AI adds pages on any paper**, several at once, with a title and text on them: lined, squared, a cover, or one of your own templates, in the size and colour you ask for. It can change the paper of pages you have, too; what is on them stays.
- **Ask AI makes a whole notebook**: its cover, its pages and what is on them, in one go. The chat has a button that puts it in the trash again as long as you changed nothing in it, and it can add to it afterwards.
- **Answers show the pages they use.** Under an answer stand small pictures of the pages it rests on, cut around the spot it means; tap one, or the words in the answer, to go there.
- **Ask AI on Home.** The sparkles on Home open a chat over all your notebooks and notes: ask what is where, be shown the page, or have a notebook made. It asks you once before it reads them all, unless Ask AI can read is already set to the whole vault, and reads nothing when that is set to this notebook only.
- **Ask AI can change a setting for you.** It shows the value now and the new one, changes it only after your yes, and can take it back.
- **The Ask AI window folds away** to a small pill, and grows a little for a long answer.
- **Flashcards.** Every notebook can have them: ⋯ › Flashcards. Write a question and its answer, and FineNotes asks it again just before you would forget it. Home shows how many cards are due today. The cards are a Markdown file beside the notebook, in the form the Spaced Repetition plugin reads. A note of your own that happens to be called "… flashcards" is left alone.
- **Make with AI**: flashcards, a study guide or both from the pages you choose, with your own AI service. You check the cards before they are saved; the study guide goes on new pages after your last one.
- **Choose what a one-finger double tap does** (discussion #522): Settings › Writing › One-finger double tap offers the same choices as the two-finger taps, and Stylus only on/off. It fits the page to the width, as before, until you change it. Set to Stylus only, the same double tap also turns the mode off again; all other touches stay ignored while it is on.
- **Typed text in an exported PDF can be selected, copied and searched, and its web links open** (#609). It works for text boxes, sticky notes and tables, in every script, and the page looks as it did. Typed text under a cover tape stays out of the PDF.
- **Choose what Clear page clears** (discussion #612). ⌄ beside Clear page, in the eraser's options, lists what is on the page, from handwriting to tables: tick the kinds to clear, and the rest stays. One undo brings it all back. Clear page itself works as before.
- **Dashed and dotted pens** (discussion #604). ⌄ after the pen's widths now has Solid, Dashed and Dotted line. Each pen type keeps its own, and so does a saved pen. Rub out the middle of a dashed line and the dashes on both sides stay where they were.
- **Animated GIFs play on the page** (discussion #622), with whatever you write over them on top. They hold still while you write or move the page. Select one with the lasso, alone or with its ink, for Pause and Play; Settings › Pages › Play GIFs turns it off for all. With reduced motion on, a GIF plays only when you ask it to; on an e-ink screen it stays still, and so it does in exports and page pictures.
- **Fill a circle, oval or box with cover tape** (discussion #612). Draw it with freehand tape and hold the pen still at the end, as you do for the pen's shapes: all of it is covered. Lift without holding and it stays the tape you drew.
- **Insert a picture from a link** (#573): Insert image › From link. Paste a link to a picture and tap Insert. The picture is saved in your vault, so it stays on the page offline and when the link stops working.
- **Change the size of an imported page** (#606). ⋯ › Change template on a page from a PDF, a scan or a picture now starts with Current page: pick a page size, or Same as other pages, and the import is made to fit it with everything you wrote on it. Nothing is cut off or stretched, and one undo takes it back.
- **Typed text can be a heading in Contents** (#633). Lasso a text box and choose Turn into › Contents heading, as you do with handwriting, or tap the list with a plus on the text bar. Its first line is filled in as the title.
- **Two pages side by side** (discussion #635): the gear (Notebook settings) › Two pages side by side. Scroll down through pairs of pages and write on both, for big notebooks and PDFs on a wide screen. First page on its own pairs them as in a book. On a narrow screen, or one held upright, you see one page at a time.

### Changed

- **Writing guides at an exact size** (discussion #634). Tap the number beside Spacing, Thickness or Opacity and type it, so squares can be exactly 5.0 mm. The spacing slider now goes by tenths of a millimetre.
- **Full screen on an Android tablet hides the clock and battery too** (discussion #612). They come back when you leave full screen or the notebook; Settings › General › Hide the status bar keeps them. Android's navigation bar stays, since Obsidian gives a plugin no way to hide it.
- **Cover tape that touches acts as one piece** (discussion #612). One tap shows all of it, another covers it, and no lines show between the strokes. Snap to PDF text lays the lines of one drag as one piece. Tape in another colour stays separate, so two touching lines can still open one by one.
- **Ctrl+V (⌘V) pastes where the pointer is** (#624): handwriting, pictures and text land under the mouse or the hovering pen, on whichever page that is. With no pointer over the page they go to the page you are looking at, no longer back to the page you copied from. Paste in the menus is unchanged.
- **Home opens as the first tab**, before your notebooks, instead of after them.
- **A comment opens in a card on the page**, beside its marker, and no longer in a window over it: the page still scrolls, zooms and takes the pen. The pencil changes the words where they stand, a tap elsewhere keeps what you typed, and a deleted comment can be brought back at once.
- **Floating windows are sized by a curved line at their corner**: the calculator, the graph, the equation, Translate, Ask AI and the Zoom box. A size a little past the least or the most gives way and springs back, and a double tap on the line brings back the usual size.
- **The lasso takes what it encloses on every page it is drawn over**, with the pages joined or apart. All of it is moved, sized, turned, copied, coloured or deleted at once, and one undo brings it back. With the pages apart, each thing lands whole on the page it is dropped on.
- **Colours stay true on dark pages.** A blue title stays blue, a red logo red and a bright orange orange, where they used to come out pastel or brown. PDF pages keep their colours nearly as by day, yellow highlights too, with blue and violet lightened until they read; ink and typed text are lightened a little where the dark paper asks for it. The PDF colours are tinodin's (#608, #617).
- **Every colour in the pen's row can be moved and deleted**, the first one too (discussion #523). Each pen has its own row, so the highlighter can do without black while the fountain pen keeps it. Only the last colour left stays.
- **What is new speaks your language**: the texts added since 3.2.0 are translated into all 42 languages.

### Fixed

- **"New notebooks go in" counts on Home too** (#632). What you make at the top of Home (a notebook, note, board, PDF, image or import) goes in that folder instead of the vault's root, and so do the Notebooks sidebar's button and an obsidian://finenotes link that names no folder. Inside a folder on Home, that folder still wins.
- **A Xiaomi pen's side buttons can do what you choose** (discussion #612), instead of turning the page or going to another board. Its buttons send Page Up and Page Down, so turn on Settings › Writing › Side buttons that turn the page (Android). A keyboard's Page keys then act as the pen's buttons too; the arrows still turn pages.
- **Back on Home goes to the folder you came from** (discussion #612), with Android's back gesture, the back arrow or a mouse's back button. At the top of Home it leaves, as before.
- **A tap with the table tool on a table picks that table up** with the lasso, with Edit table in its bar, instead of putting a second one on top (discussion #612). Dragging still draws a new one anywhere.
- **A large whiteboard with dots shows its ink again** (#618). Once a dotted board had grown to about four metres a side, its dots and handwriting stopped showing, though they were still in the file. Opening, zooming and moving around on every dotted board is much faster too.
- **Text and other things that vanished behind a twin come back.** In a notebook kept as page files, an Ask AI practice page, a paste or a duplicate could give two things the same id, and only one of them showed. Both now show, where the notebook's files still hold both.
- **Typed text no longer shows through where two cover tapes overlap.**
- **An arrow between two shapes goes along to another page** when you move both shapes there. It used to disappear.
- **Redo after a lasso over joined pages** moves or deletes everything again, also what came from the page beside it.
- **Joined pages: what you lasso and move belongs to the page you see it on.** A lasso over several joined pages used to move all of it onto one of them, so deleting that page took the ink of the others with it.

**On an iPad?** [Notesome](https://finenotes.app/notesome/?from=github&campaign=release), our native app for the same notebooks, is in beta.

## [3.2.0] - 2026-12-22

### Added

- **Your own templates in Handwrite here** (discussion #572): the Paper button of a handwriting block now has My templates too. A PDF or picture template shows whole, in its own shape. To choose before the block is made, run **Handwrite here (choose paper…)**, or pick it in the note's right-click menu. The next block starts with the paper you chose last.
- **Arrows and lines hold on to shapes in text notes.** Draw one to a box and hold: its end lands on the box's edge, and it follows when you move or size the box with the lasso. Pull the end away to let go.
- **Split a drawing in a text note.** Tap a drawing, then the split button: a line shows where it will part, drag it where you want it, and the tick splits it, with a line to type on in between.
- **Formulas in text notes.** What you write between dollar signs shows as the formula, and Attach › Equation puts one in; a tap opens it again. Between two dollar signs on each side it stands on a line of its own.
- **Links in text notes show their words**, not their address. Aa › Link, or Ctrl+K or Cmd+K, links the selected words to a note or a website; an address pasted over words links them too. A tap opens a link, and the caret beside it shows what it holds.
- **Callouts and dividers in text notes.** A callout is a tinted box with an icon, for a tip or a warning: Aa has a button for it, and a tap on its icon changes the kind. Type three dashes and Return for a line across the note. Both are Obsidian's own, so they look right there too.
- **Captions under pictures in text notes**: tap a picture, then the caption button. Obsidian and the note's search know them as well.
- **Count the words of a text note**: tap the date over it. It stays on until you tap it again.
- **Move lines in a text note.** Drag a list item by its bullet, number or box, or a heading by its chevron: what is under it comes along. Alt+Up and Alt+Down move any line.
- **Find and replace in text notes.** The search field (Ctrl+F or Cmd+F) lights every place the note holds the words, in tables and handwriting too, with a count and arrows; Replace changes one or all of them.
- **Scribble to erase in text notes**, as in a notebook, with the same switch. A shape you hold the pen still on now follows the pen until you lift it, too.
- **Change a drawing in a text note after you drew it.** The pen's palette has a lasso: draw a loop round some ink, or tap a stroke, to move, size, recolour, copy or delete it. A shape has handles on its sides, a line or an arrow on its ends.
- **More than one line in a table's cell.** Shift+Return, or the button over the table, starts a new line in a text note's cell. The file keeps it as `<br>`, which Obsidian shows as a line break.
- **Heading 4, 5 and 6 in text notes.** The chevron beside Subheading in the Aa menu opens them, or type `#### ` at the start of a line.
- **Code in text notes.** A code block shows its language, which a tap changes, has a button that copies it, and has Obsidian's own colours. Type three backticks and a language, then Return, to start one, and three backticks again to end it. Words inside a line can be code too: `<>` in the Aa menu, or a backtick on each side.
- **Contents in text notes.** A text note with headings has a Contents button in its bar: it lists them, marks the one you are reading, and a tap goes there. Obsidian's Outline and links to a heading (`[[Note#Heading]]`) now go to the right place in a text note too, opening a folded heading on the way.
- **Cut and copy take everything along in a text note**: drawings, pictures, tables and styles come with the words, in the same note or another one. Other apps get the text.
- **A link to one spot on a page** (discussion #571): select handwriting, a shape, a picture, a text box or PDF text and choose ⋯ › Copy link. Pasted into a note, the link opens the notebook with that spot in the middle and a ring round it, and still finds what you linked after you drag it elsewhere. It works in read-only notebooks too.
- **A cover for any notebook** (discussion #530): a notebook made from a PDF, or without a cover, can get one. On the first page, choose ⋯ › Add cover, then pick a design, a colour or your own picture; Home shows it in place of the PDF's first page.
- **One folder for all pages** (discussion #524): Settings › Files and folders › Folder for pages keeps the handwriting of notebooks without their own folder in one place, instead of a Pages folder next to each. It counts for notebooks made from then on; older ones keep their place. FineNotes 3.1 and older cannot open such a notebook, so update your other devices first.
- **Links to a page follow it** (discussion #530): when pages are added, removed or moved, links like `[[#page=3]]` in the notebook change with them, also after Add cover. Links in your other notes are never changed by themselves: a notice counts the ones that now open the wrong page, and its Update button changes them.
- **Handwriting blocks can keep their height** (#527): with Settings › Embeds in notes › Handwriting blocks fit their ink off, a Handwrite here block no longer gets taller while you write near its foot, nor shorter on Done. Drag its bottom edge to size it. On by default, as before.
- **Choose what a two-finger tap does** (discussion #522): Settings › Writing has a choice for a tap and one for a double tap: undo, redo, the last tool, or a tool such as the eraser, where the same tap again goes back. It starts as before: a double tap undoes, a single tap does nothing.
- **Extensions**: other Obsidian plugins can now work with FineNotes, for example to support a particular tablet. They hear when the pen touches the page and when a stroke is saved, see where the pages are, and can add a section to FineNotes settings; they cannot change your notes.
- **Clean the e-ink screen** (command): while E-ink screen is on, it turns the whole window black and then white for a moment, which clears the ghosts an e-ink screen gathers.
- **A shortcut for Page thumbnails** (discussion #545): give it a key in the notebook's shortcuts, under View and zoom, to open and close the Pages sidebar.
- **A word about Notesome**, our own iPad app, on Home after an update: one card, once What's new is closed. Close it and it stays away. It is part of the plugin, nothing is loaded for it.
- **Scan paper in Change template** (#443): the + beside My templates has Scan document. The scan becomes the paper of the page you are on, and what you wrote on it stays.

### Changed

- **A scan or picture is the page itself** (#443): from Add page, Insert image › Scan document or the command, it fills a page as wide as the page beside it, whatever its size, instead of lying on a blank page with a margin. Scans added before stay as they are.
- **Pen options fit a narrow window**: the bar wraps onto a second row, so the widths and colours stay in reach.
- **Clearer menus**: the colour picker ticks the chosen colour and has two more greys, ⋯ shows a switch for what is on or off, Add page suggests other papers when you have few recent ones, and the Welcome is easier to read.
- **Search reads the tables in your text notes**, not only the lines around them.
- **A text note's bar fits a narrow pane.** Buttons that have no room move into ⋯ instead of lying over each other.
- **Long text notes are fast and light.** In a note with a year of writing, typing a letter and pressing Enter no longer wait for the whole note, it opens about three times as fast, and only the drawings near the screen take memory.
- **A text note keeps the file name you gave it.** Only a file FineNotes named itself still follows the note's title; a daily note keeps its date.
- Light pages use a pale grey desk in light Obsidian when Desk is set to With the pages.
- **Widths are numbers from 1 to 10** (#586): the pens, highlighter, eraser and shapes show a whole number in place of millimetres, and the slider stops at ten widths, closest together at the thin end. Your pens and notes keep their widths. One that falls between two numbers shows as, say, 4.4 until you change it, and a number such as 4.5 can still be typed.
- Undo and redo are faster when writing with the pen in long notebooks.
- **Contents follow the PDF's own outline** (discussion #185): when a PDF behind your pages is replaced by a newer one, its new, renamed and removed chapters reach the notebook's Contents, with an Undo. Entries you renamed, indented or removed stay as you left them.
- **Curves have three points to edit, as in Goodnotes** (#556): draw a curve, hold, pick it up and tap the corner points button. A ring on an end bends its own side only, the one in the middle carries both, and they settle where both sides are the same, for symmetric graphs. A small dot makes both sides fuller or flatter together.
- **A U or a parabola snaps too** (#556): draw one and hold, and it becomes a clean curve in the shape you drew, with both sides the same when they nearly were. Before, only curves close to part of a circle did.
- **The input debug overlay says where late ink was held** (#427): a new line counts the pen's raw events and the screen's frames during a stroke, with the longest wait between two, so a recording shows whether the ink waited in Obsidian or before it.
- **Pen strokes on Linux no longer wait for the screen** (#427, not yet confirmed on such a machine): with a pen tablet under Wayland, whole words could show only after the pen lifted. FineNotes no longer hides the system's pointer under the pen there, as before 3.0, so the pen may show an arrow in place of the ink dot. It also takes the pen's movements as they come, and draws the ink at once when the screen's next frame is late.
- **Simple look**: Home skips repeated scans of the library when listing folders in the sidebar.
- **Pick a PDF's pages by looking at them** (#495): Import PDF › Selected pages shows every page as a thumbnail, as Export does. Tap the ones you want, in the order you want them, or type a range.
- **Next page and Previous page keep to the sidebar's filter** (#546): with "Bookmarks only" or "In the contents" chosen in the Pages sidebar, they go to the next page it shows, the sidebar open or closed, and the filter's name shows for a moment. Choose "All pages" to step through every page again.
- **Put your colours in the order you like** (#533, discussion #523): hold a colour you added in the pen's or highlighter's row and drag it along the row; the others make room. Each pen keeps its own order. Dragging it off the bar still removes it.
- FineNotes prepares long recordings for Gemini transcription and large attachments for Ask AI faster.
- **Faster sorting in large vaults**: Home, the Notebooks sidebar and the vault file pickers sort names more quickly, in the same order as before.
- **The lasso picks up folded sticky notes** (#533): circle a folded note, alone or with other things, to move, copy, recolour or delete it without opening it first. A tap still opens it.
- **The iPad's status bar stays hidden** whenever Obsidian is open, not only in full screen, for more page. Settings › General › Hide the status bar brings the clock and battery back.
- **The cursor dot is the ink alone**: the dot under a hovering Pencil (and the mouse's ink dot) no longer has a white rim and dark ring. The pen's settings › Outline the dot puts them back, for white ink on white paper.
- **Snap to Text excludes adjacent punctuation when highlighting words** (#537): snapping onto a word now leaves out surrounding commas, periods, quotes, and parentheses by default (while keeping contractions and decimals like `don't` and `3.14`), and still includes punctuation when you drag across it.
- **Clean the e-ink screen in your language**: the command's name is translated into all 42 languages FineNotes speaks.
- **What is new speaks your language**: the texts added since 3.1.0 (finger taps, links to moved pages, Add cover, the pages folder) are translated into all 42 languages.
- **Pages on e-ink have a crisp edge**: the desk is one of the screen's own greys, and each page has a thin line round it instead of a soft shadow, which an e-ink screen showed as a speckled grey.
- **Smoother trackpad zoom**: pictures and selection handles settle into place when you finish zooming, saving work while the page changes size.
- **A scribble about to erase shows in grey on e-ink**, or in black for a light pen, instead of red: a black-and-white screen showed the red as a grey close to many pens' own.
- **Pages and Search** keep the notebook in view as the sidebar slides in or out. The page number and zoom stay in place.
- **E-ink screen knows Viwoods tablets** (discussion #309): Auto now turns it on for a Viwoods, such as the AiPaper Mini, as it does for a Boox.
- **Selecting a shape by its outline** leaves the handwriting inside it in place. Use the lasso to move both together.
- **E-ink screen holds the page still**: the page stops where the finger lifts instead of coasting on; a page turn, a jump to a page, the spring back from an edge and a zoom land at once instead of gliding; FineNotes' bars, menus and dialogs lose their frosted glass and soft shadows and float on a thin line instead; and Draw ahead of the pen stays off, as its tail ghosted. A pull past the last page still adds one, and a flick still turns a page.
- **Faster startup**: FineNotes prepares each tip illustration the first time you see it.

### Fixed

- **Adding a PDF to a page no longer asks for a notebook folder** on a phone or tablet: a PDF put into a notebook could be taken for one shared to Obsidian.
- The template picker's **Cancel** and **Apply** buttons are no longer cut off at the bottom of the dialog on a lower screen.
- **A text note saves only what you changed**: every other line of the file stays exactly as it was written, in Obsidian or another app. Before, one typed letter could turn "J. Smith" into "A. Smith", restart a list at 1, make a fourth-level heading a third, and drop a code block's language, a formula's backslashes and a table's alignment. `_italic_` and `__bold__` from other apps now show as such.
- **Thin lines while erasing** (#570, not yet confirmed on an iPad): zoomed in with a large eraser, its ring could leave a trail of short horizontal lines until you stopped erasing. The ring is now drawn in a way that should leave nothing behind.
- **Quick strokes stay separate when Obsidian is busy** (#275): when the app paused for a moment while you wrote, a stroke that began close to the end of the last one was joined to it instead of becoming its own. FineNotes now goes by when the pen itself lifted and landed.
- **Your last strokes are saved when you leave a notebook**: opening a note in the same tab, or closing the tab, now saves the notebook first. Before, the last few seconds of work were only kept in the local backup, so opening the notebook again at once could show a stroke you had dragged to another page on both pages, or bring back ink you had just erased.
- **Local backup puts moved things back once**: after Obsidian is closed in the middle of a save, ink, text boxes, pictures and tables dragged to another page come back only where you put them.
- After copying a screenshot, Paste in FineNotes now inserts the screenshot instead of previously copied ink.
- **Tapping a selection's menu with a pen tablet no longer opens the pen menu** (#567): with a pen that reports no pressure, the pen menu came up over the selection's own menu and kept coming back.
- **Clearer short labels in 24 languages**: some buttons and names were translated in the wrong sense, for example Reset as Restore in Czech and Slovak, tools as devices in Belarusian, Record as Copy in Amharic and grey as brown in Nepali. They now say what they do.
- **Notebook folders in the file explorer behave like files**: "Reveal active file" and expand-to-active now land on the notebook's folder instead of doing nothing. While its notebook is open, the folder row looks like an open file in any theme (accent overlay, weight and colours in every state), and a NOTEBOOK badge, where files show their extension, replaces its icon.
- **Notebooks with a folder of their own are sorted among the files** (#580): the file explorer lists them by the sort order you chose, name or date, instead of up with the folders. Other folders stay on top. It belongs to the setting Show notebook folders as notebooks.
- **The chisel highlighter keeps its square ends** (discussion #544) on PDF text and on a line straightened by holding the pen still. Both came out round, whichever tip was chosen. On text, the highlight now starts and ends exactly with the words.
- **Text inside a sticky note stays locked to the note while dragging** (#531): dragging a sticky note whose text box was focused or held now parks its DOM textarea immediately so the text moves clipped inside the sticky note on the wet canvas instead of shifting or lagging outside it.
- **Changing a page's margins keeps that page in view** (#496): adjusting margins on a page — especially the last page of a notebook — now anchors on the middle of the page being edited instead of letting the view drift onto an earlier page as the scale changes.
- **Sharper lasso screenshots on PDFs and pages** (#538): taking a picture with the lasso tool now rasterises PDF backdrops at the exact capture resolution instead of upscaling the low-resolution screen cache, and captures small regions at up to 4× scale.
- **Lasso screenshot pill stays on screen near edges and corners** (#532): the camera button shown after lassoing an empty area of a page now flips and clamps inside the visible pane instead of clipping off the edge.
- **Lasso no longer lags or splits on brief Apple Pencil contact flickers**: lasso redraws now coalesce to one animation frame instead of redrawing on every high-rate pen move, and a brief pen lift-and-land flicker (`<= 50 ms`, `<= 16 px`) carries the same lasso loop on instead of cutting it mid-stroke.
- **Laser pointer**: brief Apple Pencil contact flickers no longer split the laser trail into separate segments with gaps; quick lift-and-land pairs within 50 ms rejoin the trail seamlessly, matching the pen.
- **Sidebar PDF thumbnails load right away and look crisp**: scrolling rapidly through a long PDF notebook's Pages sidebar defers uncached thumbnails briefly while scrolling, cancels thumbnails that left the viewport, prioritises thumbnails currently on screen, and progressively downscales PDF rasters for sharp preview text.
- **Smoother fading laser trail**: with Hold laser trail before fading off, the laser beam now stays bright briefly behind the pen and fades smoothly along slow strokes without choppy gaps or flat-ended chunks, while keeping pen width, pressure, tilt, and a steady dot when held still.
- **Stroke stabilization starts at pen-down and stays steady when your speed changes**: with Stroke stabilization on, the first few millimetres of a stroke now appear right away instead of popping in all at once; speeding up or slowing down mid-stroke no longer adds extra lag or pulls curves off course, and the trailing tip follows the pen smoothly at its real width. Stabilization at 0% and automatic whole-pixel smoothing are unchanged.
- **FineNotes asks where to save a shared PDF as a notebook** even when sharing starts Obsidian or the PDF lands in a folder like `./attachments` beside a note. On mobile, you can also use **Import into vault** for a single PDF without opening it.
- **No dark half-dot at the end of sliders**: sliders in tool menus no longer show a faint overlapping semicircle at the right end of the bar in Dark and Glass themes.
- **Pinch to zoom** no longer makes the page jump sideways as it grows wider than the pane.
- **Desynchronized canvas is back in Settings › Troubleshooting** (#497): the switch was taken out of the settings in 2.10, although the README still pointed to it. On some Android tablets the stroke just drawn flickers when the pen lifts; switching it off stops that. It applies to notebooks opened after the change.
- **Smoother curves from a slow Android pen**: a pen that reaches Obsidian fewer than 100 times a second (a Viwoods AiPaper Mini's arrives about 70 times) had its fast curves drawn as straight pieces. FineNotes now learns the pen's rate from its strokes and fills the curve in between its samples, as it does where no in-between samples come at all. Copy shape diagnostics shows the rate it learned. The iPad is unchanged.
- **Round colour swatches** stay round in desktop themes that change the shape of buttons. The corners of highlighted tools also fit inside their menus.
- **No pause after writing a letter like m or w** with Scribble to fill on: such a letter can look like a scribble, and FineNotes then looked for a region round it to fill by flooding the whole page, twice. That held the next stroke up by most of a second on a slow tablet (a Viwoods AiPaper Mini), and a moment on any. It now stops looking as soon as the region is too big for the scribble to fill, which is almost at once: less than a tenth of the time on that tablet. What gets filled is unchanged.
- **The text size shown updates when a text box is resized by its corner** (#494): the size number in the text options kept the old size until the box was selected again.
- **Open in notebook** now keeps the highlight round the handwriting if you scroll before it fades.

**On an iPad?** [Notesome](https://finenotes.app/notesome/?from=github&campaign=release), our native app for the same notebooks, is in beta.

## [3.1.0] - 2026-12-11

### Added

- **Grape 3** (the handwriting recognizer model): it reads other people's handwriting better (7.8 % of characters wrong for writers it had not seen, from 9.8 %) and reads six new maths signs, ∑ ∫ ≤ ≥ √ π. On any page, not only in calculation notes, a line that is mostly digits and signs, such as a date like 12/03 or a sum like 3x + 2 = 11, is now read as maths. Its download card says a new, more accurate model is out; a model learned from Grape 2 does not carry over, so the card offers "Download and learn my handwriting", which downloads Grape 3 and learns again from the practice sheets you already wrote.
- **Share a PDF to Obsidian and it becomes a notebook** (PR #451 by fariszyzy): on a phone or tablet, Share › Obsidian on a PDF now asks which folder to put it in and makes it a notebook there, the PDF moved beside it. Close the folder picker and it stays a plain PDF. Settings › Pages and notebooks › Ask where to put a shared PDF turns it off.
- **Zoom and pan in Handwrite here** (PR #477 by koltensaccount): a magnifier on the block's toolbar lets you pinch, pan and wheel-zoom inside the block to write small; off again, it goes back to the note's width and a finger scrolls the note.
- **Copy embed** (PR #476 by koltensaccount): a Handwrite here page's menu, in the page sidebar and in ⋯, copies the block's embed, so a block deleted from a note can be pasted back.
- **Stretch a shape along one side** (PR #445 by koltensaccount, discussion #382): a selected closed shape has a slim handle on each side; dragging one stretches it that way only, keeping its line width, a rounded box's corners round and its label in place. Edit points now shows only the shape's points.
- **Slide a connector's runs** (PR #446 by koltensaccount, discussion #382): tap a connector between two shapes and drag the handle on any of its runs to move that run sideways; it snaps into line with the connector's other runs and with other connectors, and the bend stays when you move the shapes.
- **Scan, PDF or picture from Add page** (FineNotes#443): the + popover has Scan document and From a PDF or picture…, under More from templates…. A scan, a PDF's pages or a picture (on a page of its own) go where Before / After / Last page says. Document scans also offer an unfiltered **Original** option alongside Colour, Greyscale, and Black & white, and save at higher JPEG quality so text stays sharp.
- **A picture as the cover.** The cover row in New notebook and Change cover has a Picture card (the image icon): choose a photo, take one, or pick a picture from the vault, and the cover becomes that picture, the way New › Add image on Home makes a page: the cover takes the picture's shape, the picture fills it and is locked, so a stray pen or finger cannot move it. It shows on Home, in the notebook and in exported PDFs. A photo is saved beside the notebook, as a placed picture is. Pictures you have used stay under **My covers** in the same place to pick again (✕ takes one off the list; the file stays in your vault). Choosing a design again takes the picture off. Pages made with Add image on Home are locked too.
- **Layers on boards** (FineNotes#440): a board can stack up to five layers, as in Procreate: draw on one at a time, hide one with its eye, lock one, drag to reorder, rename, or hold one and let go to delete it. On a one-layer board, ⋯ › Layers adds the second; from then on a Layers button before ⋯ shows the layer you are on. The lasso's More › Move to layer moves a selection. Hiding is per device: a hand export and Ask AI leave hidden layers out, the Companion PDF keeps them all. Normal pages are unchanged.
- **Bookmarks on a board remember their spot** (FineNotes#440): on a board, ⋯ › Bookmark this spot keeps the place in view and its zoom, and a board can hold several. They show as small pictures under the board in the page sidebar, with the red ribbon: tap a picture to go back there, tap its ribbon to take it off (or ⋯ › Remove bookmark while you are there). A board bookmarked before keeps its bookmark, for its start.
- **Turn the ruler with a mouse** (FineNotes#423): drag the ruler, set square or protractor by one of its ends to turn it about its middle, snapping lightly as two fingers do; the cursor shows ↻ over the ends. Dragging it anywhere else still slides it, and Shift + the wheel over it still turns it a step.
- **The ruler's angle as a small dial** in its middle, set square and protractor too: a faint badge with the whole degrees inside, 0–179 counted up from level to the right (turned 25° clockwise it reads 155, not -25), turning with the ruler and always upright. It replaces the "30°" readout, which read 0–90 and could not tell the two leans apart.
- **Tool menus from More tools.** A More tools row whose tool has a menu of its own (Ruler, the lasso) ends in the same ⌄ as its button on the bar; tap the ⌄ for the menu (the ruler comes out with it), the rest of the row as before. And a tool held on the bar can be let go anywhere over the open More tools menu to put it there, as well as on the toolbox button.
- **Put a pen type away** (PR #403 by sage-sage): hold a pen in the pen's row and drag it off the pill, and the row closes behind it. While a pen is held, the pen menu's ⌄ shows a crossed-out eye: let go on it (or well off the pill) to hide the pen. It waits under Hidden pens in the pen's menu (not a pinned or saved pen's); tap it to use it, or hold it there and drag it back onto the row. The pen in hand can be hidden too; the next pen in the row takes over.
- **See when a scribble will erase** (PR #402 by sage-sage): with Scribble to erase on, the stroke turns red while the pen is still down once lifting would erase it (blue for a red pen), and back to the pen's colour if it stops qualifying.
- **Fold Continue and Recent on Home** (discussion #425): tap either heading to fold it away, as All notebooks already does; this device remembers. With both folded, their headings share one line.
- **Arrange the page on its sheet.** ⋯ › Margin has Arrange…: the sheet is the page, and its PDF page (or a paper page, ink and all) lies on it. Drag a pill on any sheet edge, or a corner, to set the margins; drag the page to move it; pull a PDF page's corner dots to make it bigger or smaller, still sharp and selectable, with the ink you wrote on it scaling along. Edges and the page snap to equal margins, A4 and Letter shapes and the paper's lines, with a red guide. Import PDF's Room for notes row has the same fourth icon, and Home's + › Import PDF, the PDF file menu, the command and the New notebook dialog's Import PDF now show a dialog to pick pages and room before the notebook is made. Interaction adapted from PR #410 by koltensaccount.
- **Room for notes below slides.** Import PDF › Write on it has a Room for notes row: none, beside or below each page. The page grows with lined paper and the slide keeps its size. ⋯ › Margin has a fifth side, Room below (discussion #383).
- **Equations in print quality** (PR #429 by trubmd): typed equations are set like LaTeX: real italics, fractions, roots, big sums and integrals with their limits, sharp at any zoom and in the PDF export. The typesetting is a download of about 2 MB, offered the first time you type an equation and in Settings › Models on this device; without it equations keep the simpler look. Matrices of three rows or more, bars and arrows over letters and tall straight brackets keep the simpler look for now.
- **Draw ahead of the pen** (experimental, off; FineNotes#287): in Settings › Troubleshooting, draws a few pixels of the pen's predicted path ahead of the ink while you write, for old or high-latency devices (some Android tablets show ink a little late). It is redrawn as the pen moves and never kept in the stroke.
- **PDFs with a password** open: FineNotes asks for the password once and keeps it in Obsidian's keychain on this device, so the PDF opens without asking next time, and other PDFs with the same password (a course's handouts) open too. The PDF itself stays locked. Cancelled? Tap the locked page to be asked again.
- **A dictionary in Translate** (discussion #400): translate a single word
  (or a short phrase) and its meanings show under the translation, on the
  device, for every language Translate has; translate a word into its own
  language to only look it up. Each language's dictionary, from Wiktionary,
  downloads together with its translation model, and the download card says
  so; with the models already here, it is offered under the word.

- **Rotate page** in a page's menu in the page sidebar turns the page a
  quarter turn clockwise with everything on it, so a slide that came in
  sideways is turned upright in FineNotes; exports keep the turn (#387).
- **Copy page and Paste page** in a page's menu in the page sidebar: copy a
  page in one notebook or imported PDF and paste it after any page of
  another, with its paper (the PDF page included), ink, text boxes and
  pictures (#387).
- **Export without annotations**: in a notebook made from a PDF, the pen switch in the Export dialog leaves your ink, highlights, text boxes and pictures out, so the PDF exports clean; the next export starts with them again (#387).
- **Text box height**: a text box has a pill on its top and bottom edge too, which makes the box taller or shorter without changing the size of its text; the drag stops at the text, and dragged back to the text the box grows with what you type again; text typed past a set height scrolls inside the box (#387).
- Three new styles (Settings › General › Style, or Customize toolbar). Island
  makes the toolbar a capsule that floats clear of the screen's edges. Clay
  makes it soft and puffy: round shapes, no outlines, and the tool in hand
  pressed in. Sketch looks drawn with a pen: uneven corners, ink outlines,
  and the tool in hand circled.
- Four new sets of colours: Crimson, Sakura, Lagoon and Graphite.
- **Seven new tips**: copy into other apps, the pen's cursor, a laser of
  your own, Lock toolbar, keeping tool options open, adding up a column,
  and Grape learning the words you correct. "Text into your handwriting"
  now says it needs the practice lines.

### Changed

- **Large circles and ellipses stay round** (PR #489 by aburousan): a big shape made by holding the pen is drawn with more points, so it no longer shows flat sides, zoomed in or not.
- **Undo after Scribble to erase keeps the scribble** (FineNotes#485), as in Goodnotes: the first Undo brings back what was erased and leaves the scribble on the page as ink, so shading or hatching taken for a scribble is not lost; a second Undo takes the scribble away.
- **A lighter plugin file.** `main.js` is about 1 MB smaller (5.8 MB to 4.8 MB), under the 5 MB that Obsidian Sync's Standard plan syncs, and FineNotes loads a little faster. Nothing it does changed. What's new carries the latest eight releases and links to the full changelog on GitHub.
- **The ruler's angle snapping is a light catch** (FineNotes#423): it holds a turn within 1° of a step, level or upright, and lets go, so a slow turn reads every degree; before, it pulled from 5° away (10° at level and upright), and a turn went 70, 75, 90.
- **The pen's cursor looks like the pen in hand** (discussion #400): under a
  Pencil hovering over the iPad the dot is the size of the line it writes
  instead of up to eight times as wide, the highlighter shows a circle as wide as it marks (a
  bar with the chisel tip), and a slow move glides.
- **Full screen hides the iPad's status bar too** (discussion #400): the
  clock and battery go while you are in a notebook shown full screen, and
  come back in any other tab or when full screen is off.
- **Cmd/Ctrl+F searches the notebook**, unless you gave that key to something
  else, here or in Obsidian's Hotkeys; change it under Settings › Shortcuts
  (#400).
- **A page whose PDF is not on the device says so**: "Missing PDF" and where it
  should be, centred near the top of the page at a size you can read (it was a small
  grey line in the corner, its path cut off); a PDF that is there but cannot
  be read is named (discussion #400).
- **Make shapes snaps boxes level and sizes without turning** (discussion
  #382): a box sketched within 15° of level snaps level; while you still
  hold, moving the pen resizes a closed shape at its angle (lines and arrows
  still turn); a turned shape's selection frame, handles and knob lie along
  its own sides, and it shows no side dots for linking (a level one does).
- A selection made with the rectangular lasso shows its resize handles
  straight away; the button beside ⋯ still hides them.
- Dropdowns inside a menu take the shape of the style: square in Retro,
  bordered in Brutalist, Line and Fluent, pressed in for Soft. They kept
  Default's round shape in every style.
- Looks, corrected. The selected tool is easier to see in the light Nord,
  Rosé Pine, Solarized and Tokyo Night palettes (their accent is a shade
  darker). Material and Fluent keep their bars neutral and leave the accent
  to what is selected. The Paper style is now called Line. The Compact style
  is gone, since its tools were smaller than a finger needs; if you used it,
  FineNotes now shows Default.

### Fixed

- A Handwrite here block whose paper you changed keeps it after Done; it went back to its old paper on reload (PR #479 by koltensaccount).
- Hiding or reordering pens by dragging works with a stylus too (S Pen, Apple Pencil), and a drag cancelled with Escape leaves nothing behind (PR #466 by koltensaccount).
- **Zooming into a PDF page sharpens much sooner**: the part you zoomed into is drawn sharp in one pass, before the rest of the page, and with pages across the next page shows beside the one you zoomed into again.
- **PDF pages no longer stay blurry where they scrolled in**
  ([FineNotes#468](https://github.com/Joost-8/FineNotes/issues/468)). After
  scrolling, the part of a PDF page that came into view first could stay
  soft while the rest of the page was sharp, until you zoomed. It is now
  drawn sharp as soon as the page is the one you read.
- **No grey above a zoomed-in page with pages across**
  ([FineNotes#449](https://github.com/Joost-8/FineNotes/issues/449)). Zoomed
  in on a page, its top and foot stop at the screen's edges, as its sides
  already did. A band of grey used to show above and below every page, and
  above a page shorter than the notebook's tallest it could fill most of the
  screen. Turning to a page of another height lands as far down it as you
  were on the last one.
- Jumping to a distant page (more than 2 pages away, from the sidebar, Contents, search, or page tabs) now teleports straight to the destination with a brief GPU-only arrival cue instead of gliding through every intermediate page, reuses the sidebar's already-cached thumbnail on frame 1 so there is no blank white flash, and cancels off-screen sidebar thumbnails when scrolling fast.
- Lower ink latency and fewer stalls between fast letters, especially on older tablets: pen-down caches the surface bounds instead of measuring layout on every sample, pen moves avoid per-sample string/Set allocations and idle ruler listeners, wet-layer repairs stroke plain pens directly with memoised paper shade, stroke lifts defer shape diagnostics and circle-to-lasso hit checks until actually needed and skip full-notebook overlay syncs, and scribble-erase preview backs off only when a slow device takes >2 ms to check (FineNotes#275, FineNotes#287).
- On Linux, a pen tablet no longer changes the system cursor at every
  stroke: with the Ink dot or Crosshair cursor, the page now hides the
  system cursor once while the pen is over it and draws the dot itself, also
  while you write. This may fix strokes appearing only after the pen lifts
  under Wayland (FineNotes#427; not yet confirmed there).
- Rapid pinch-zooming in large PDF notebooks no longer freezes frames: pinch motion scales the dry canvas on the GPU via CSS transforms, skips redundant forced layouts and full-notebook overlay loops while fingers are down, cancels obsolete in-flight PDF detail tiles when a new zoom starts, prioritizes visible detail ahead of off-screen neighbours at rest, and cuts post-zoom sharpen delays.
- Continuous quick page turns stay smooth on 120 Hz and older tablets: each tile now skips strokes outside its bounds before tracing `Path2D` runs, uncached pages obey the frame budget instead of rasterising every tile in one frame, move-only turn frames prepare the next page ahead of the turn (plain pages only; PDFs stay at rest), and the Input debug overlay throttles DOM reads while moving (FineNotes#201).
- Search on large PDF notebooks no longer lags, stalls page loading afterwards, or crashes low-memory iPads: the PDF worker cleans up pages after reading and yields background search text to active page renders, search indexing skips annotations/links/operator lists and stops hammering the worker once Search closes, scrolling past already-indexed pages no longer re-indexes them, and folding/matching cuts memory by ~92% and exits early past the 1,000-result cap (discussion #400).
- On a board, going to a heading from the Contents tab now marks that heading as the one being read; the one before it stayed marked, since the view puts a heading in the middle of the pane and the mark looked a third of the way down.
- Sync hardening across Obsidian Sync, iCloud, Google Drive, and Syncthing: commit-after-write page saving prevents phantom missing pages after transient write failures, live reloads merge uncommitted strokes instead of overwriting them, remote missing/stale/conflict files no longer lock the whole notebook read-only, 0-byte initial opens are held with retry backoff, backgrounding flushes unsaved pages within the 2 s debounce window, and an out-of-vault local recovery store keeps rolling backups and an unsaved write-ahead journal on device.
- Importing from Goodnotes brings its shapes over: lines, rectangles, circles and ellipses, triangles, stars, curves and straight highlighter lines, made with the Shapes tool or by holding the pen. They were dropped without a word before; now each is a FineNotes shape in its own colour and width, where Goodnotes drew it (FineNotes#442).
- On an iPad with a keyboard, the Pencil no longer lassos with the pen or highlighter in hand after a Cmd shortcut that leaves the app (Cmd+Tab, Cmd+Space, Split View); Cmd or Ctrl lends the lasso only while you hold it (FineNotes#439).
- A notebook open in two panes on one device (Split right) shows what you
  write in one pane in the other again, as before 3.0, and writing in both
  no longer loses the ink of either (discussion #426).
- Beautify right after a spelling fix no longer breaks the corrected word or
  writes part of it again: the word written in your hand is left as it is.
- Pages across: turning to a page of another shape (a slide after an A4
  page, by a swipe, the arrow keys, Present or the page list) zooms to fit
  it during the turn, instead of landing at the old size and then jumping.
- Picking a spelling correction leaves nothing underlined, and the word
  rewritten in your hand shows "Writing it in your style…" (with Don't show
  again); putting right a word Grape misread no longer offers a rewrite.
- Home: holding a notebook or folder lifts its picture and you drag it into a folder (no more dark box behind it on the iPad); holding it still a moment longer selects it instead. A picked folder is ringed along its own outline.
- A task ticked in the Tasks plugin stays ticked: since 3.0 the notebook
  wrote it back as not done at its next save, keeping the done date (#413).
- Spelling and reading suggestions wait until the pen has rested 3 seconds, and writing again restarts the wait, so a word still being written is no longer underlined.
- Dragging a text box right after selecting it moves only the box: the page
  no longer scrolls with it under a finger, and the Pencil no longer starts
  a lasso under it (#389).
- Writing again right after a pause no longer competes with the work FineNotes
  does in the background while you rest: reading a page of handwriting on
  the device stops as soon as the pen touches the page, and a big
  notebook's first save and the search for the next page to read no longer
  hold the app in one block (#275).
- Customize toolbar on an upright iPad, or with several pens on the bar: the
  tray no longer covers the bar's second line, and a pen carried onto the bar
  lands on the line it is over (discussion #400).
- Turn into › Handwriting writes every line at one size, writes a word it got wrong again on its own, and draws a lone "/", "+" or arrow with the pen, so a longer text reads like one page of your writing.
- In a PDF notebook the next page, seen from the edge of the one you are
  reading, is drawn sharp once the view rests (#388).
- Zooming a PDF notebook on a tablet holds up less as the sharper page comes
  in.
- Search this notebook in a big book: typing and reading the book's text no
  longer hold up the app, in the sidebar or the list of pages. Pressing several
  results one after another stays on the last one; an earlier result could fly
  the page back (#400).
- The Line and Fluent looks draw their line under the selected tool; it
  never showed.
- Looks in a dark theme: Soft no longer has a white glow round its bars,
  Glass loses its bright rim, and Brutalist and Retro cast a black shadow
  instead of a pale block, under the lasso's bars too.
- The Retro look no longer breaks a long name inside the word in the ⋯ panel.
- On a page whose own paper is dark (a dark template or custom paper), with
  Dark pages on, the toolbar's colour swatches show the ink as it is drawn: a
  white pen no longer shows as a black swatch (PR #401 by sage-sage).
- The pen's cursor has a thin dark rim around light ink, so on dark paper the
  dot reads as wide as the line it writes (PR #416 by sage-sage).
- The laser's cursor takes the laser's own colour; it was always red (PR #380
  by koltensaccount).
- In the page sidebar, a very short page no longer cuts off its bookmark
  ribbon (PR #381 by koltensaccount).
- A beta shows the What's new of the release it leads to.

## [3.0.0] - 2026-11-30

FineNotes 3.0 goes beyond notebooks: text notes you type into, handwriting
inside your Markdown notes, lecture PDFs kept beside your notes, translation
on the device, and Beautify, which writes your words again, neater, in your
own hand. Notebooks now sync page by page.

### Added

#### New kinds of notes

- **Text notes.** A second kind of note beside notebooks, in the manner
  of Apple Notes: you type into it, and handwriting and pictures sit in
  sections of their own between the paragraphs. New › New note on Home, the
  file list's right-click menu, or the command "New text note".
  - Tap anywhere and type. The first line is the title. The bar has three
    groups, as in Apple Notes; its Aa menu has the text styles, bold,
    italic, underline, strikethrough and a highlight, and dashed, bulleted,
    numbered, lettered and check lists, indent and quote. Typing `- `,
    `1. `, `[] `, `> ` or `# ` at the start of a line makes the list or
    heading, as in Markdown. Tables, highlight colours and folding headings
    too.
  - The pen button, or simply the pen touching the space under the note,
    starts a handwriting section across the note's width, on blank, lined,
    squared or dotted paper. It grows as you write toward its foot, and a
    held stroke snaps into a shape. The pen's palette docks on any side.
  - Handwriting is read on your device: search finds it, and a section can
    be turned into typed text. Search on the note's bar looks through every
    text note and notebook. Typed and handwritten sums show their answer,
    function lines offer their graph, and the calculator, recordings and
    Ask AI are on the bar.
  - `[[links]]` with suggestions, and a Share button: Export as PDF (pick
    the pages), Export as Markdown, Copy as text.
  - The file is ordinary Markdown, `Title.note.md`, named after the note's
    title: it reads in any Markdown editor, and Obsidian's search, links and
    sync treat it as a note. A change made on another device is merged
    section by section.
- **Handwrite here** ([#312](https://github.com/Joost-8/FineNotes/pull/312),
  thanks @bendi087): in a Markdown note, the command puts a handwriting
  block at the cursor and opens it for the pen in place. The blocks are
  pages of one notebook per note (Settings › Embeds in notes picks another
  place; the first use asks once), take the note's look, show their
  notebook's writing guides, and show in reading view and exported PDFs.
- **PDF tabs** ([#263](https://github.com/Joost-8/FineNotes/issues/263)):
  keep lecture PDFs beside a notebook's notes, as tabs inside the same
  view. Importing a PDF asks "Keep beside notes" or "Write on it"; a PDF's
  file menu has "Keep beside notebook…". On a PDF tab you write, highlight,
  erase and lasso; each tab keeps its own place and undo, and the sidebar's
  Contents shows the PDF's own bookmarks.

#### Your handwriting

- **Beautify handwriting.** Lasso some lines and choose **Beautify** in the
  ⋯ menu, or hold a word and choose **Beautify this word**. Your words are
  written again, neater, in your own hand, where yours were, by Dostoyev
  (handwriting writer model, a one-time download, run on your device):
  lines are set level (on the paper's rules when it has them), words flat
  on the line, letters standing and leaning evenly, margins aligned. It
  needs your practice sheets (at least 10 copied lines); without them
  Beautify only tidies. Formulas, tables, single letters and words Grape is
  unsure of stay your own ink; for the least sure words it asks first, a
  few per selection. How neat it writes is a slider at the end of the AI
  menu, from most like your ink to neatest. One undo puts it all back.
- **Write it in your handwriting.** Once Beautify can write in your hand: a
  corrected word can be written again in your hand in place of the old
  ink; a text box, pasted or typed, turns into your handwriting with the
  lasso's **Turn into › Handwriting** (wrapped to the page, on its rules,
  never over what is already there); and calculation notes write a plain
  number answer after your "=" in your hand.
- **Grape reads Dutch, German, French, Spanish, Portuguese and Italian.**
  A page written in one of them is recognised by its words, and the first
  time, FineNotes offers that language's pack (1 to 2 MB, once; listed in
  Settings › Models). With it, about a third as many words are misread.
  Accented letters are still read without their accents.
- **Translate** ([#300](https://github.com/Joost-8/FineNotes/pull/300)):
  select PDF text, a highlight or text boxes and tap **Translate**, or open
  the Translate tool from More tools. The text is translated on your
  device, in a window with Read aloud, Copy, Replace and Add as text box;
  nothing leaves the device and no key is needed. An AI service can
  translate instead.
- **Spelling apart from reading.** A word whose letters Grape is sure of
  but which is not a word is underlined red and wavy, and its card asks
  "You wrote …" with the spelling fixes; picking one rewrites only that
  word in your hand. Other underlines ask what Grape misread, and teach it.
  Underlines come a second after the pen rests.
- **Corrections tell Grape's misreads from your own mistakes.** On the word
  card, **Should be "…"** says you wrote the word wrong: search finds the
  word you meant, while Grape keeps the ink labelled with what you really
  wrote. **Type what it says…** asks which it was: **Grape misread it** or
  **I wrote it wrong**.

#### Tools and toolbar

- **Writing guides** ([#335](https://github.com/Joost-8/FineNotes/pull/335),
  thanks @koltensaccount): lines, a grid or dots over a notebook's pages to
  write along, never printed or exported. Each notebook has its own; turn
  them on from More tools; on the bar, the button's arrow sets their look,
  as the ruler's does.
- **Move tools and the toolbar by holding them**
  ([#337](https://github.com/Joost-8/FineNotes/pull/337), thanks
  @koltensaccount): hold a tool to drag it along the bar, into ⋯ or back;
  hold a pen in its options to pin it to the bar; hold the bar's empty
  space and drag it to another edge. **Lock toolbar** (in Customize
  toolbar) turns these off.
- **Erase one kind of ink**
  ([discussion #342](https://github.com/Joost-8/FineNotes/discussions/342),
  thanks @ElhamRp): the eraser's "All ink" list has a switch for each kind:
  Handwriting, Highlighter, Shapes and Arrows. "Highlighter only" and "Pen
  only" carry over as they were.
- **Favorite and recent stickers**
  ([discussion #342](https://github.com/Joost-8/FineNotes/discussions/342),
  thanks @ElhamRp): every sticker in the picker has a star; starred
  stickers gather under Favorites, and Recent keeps the last 12 you placed.
  The folder-plus after the tabs makes a new collection.
- **Laser pointer: Hold mode and a glowing trail**
  ([#328](https://github.com/Joost-8/FineNotes/pull/328)). With Hold on,
  what you point out stays until a second after the pen lifts, then fades
  together, so you can write a short explanation while presenting.
- **A laser pointer of your own on the toolbar**
  ([#374](https://github.com/Joost-8/FineNotes/issues/374)): the pen dialog
  (New pen in Customize toolbar or in Saved pens) has the laser as a sixth
  type, with its colour, four widths and Hold. A saved laser takes a key 1
  to 8 and can be pinned to the bar next to the pens: one tap to point, one
  to write. The laser in the pen's menu and `L` stay the default one.
- **The pen's cursor on the iPad, in beta**
  ([discussion #353](https://github.com/Joost-8/FineNotes/discussions/353)):
  with an Apple Pencil that can hover, holding it just above the page shows
  where it will write. Pen settings › Cursor over the page picks the dot, a
  crosshair, or none.
- **Keep tool options open or closed**
  ([#338](https://github.com/Joost-8/FineNotes/pull/338), thanks
  @koltensaccount): a setting in General, off by default.
- **Copy and Cut reach other apps**
  ([#333](https://github.com/Joost-8/FineNotes/pull/333), thanks
  @koltensaccount): a lasso of text boxes pastes elsewhere as formatted
  text, anything with ink or shapes as a transparent picture; pasted back
  into FineNotes, it stays editable.
- **The By-line lasso selects a PDF's text** by dragging over it, line by
  line, as a PDF viewer does; the PDF text bar offers Copy, Highlight and
  Ask AI.
- **Insert space on boards, and on paper without lines**
  ([discussion #276](https://github.com/Joost-8/FineNotes/discussions/276)).
  With the lasso on **By line**, press anywhere and drag down: everything
  below moves down, by whole dots or squares (drag right to push things
  right). Drag back up to close empty space; it never closes over
  anything drawn. One undo puts it all back.
- **Text dropped on a page becomes a text box**
  ([discussion #288](https://github.com/Joost-8/FineNotes/discussions/288)),
  for example paragraphs dragged from another app in Split View.

#### Export, sync and AI

- **Notebooks sync page by page**
  ([#274](https://github.com/Joost-8/FineNotes/issues/274)). A notebook
  keeps its pages in small files of their own, one per page per device, in
  a `Pages` folder beside it. A save writes only the pages you changed, so
  Obsidian Sync stores a few MB an hour of writing instead of hundreds, no
  file nears Sync's 5 MB limit, and two devices writing in one notebook at
  once both keep their ink. Every notebook moves over by itself at its
  first save after updating. While some pages are still on their way it
  stays read-only. A device still on an older FineNotes opens such a
  notebook read-only until it updates; for it, **Export notebook as one
  file** (in the command palette) makes a copy in the old layout.
- **Companion PDF** ([#310](https://github.com/Joost-8/FineNotes/pull/310),
  thanks @bendi087): a notebook can keep a PDF of itself up to date, made
  when it closes, when it has been left for a while, or with Update now.
  Turn it on in the notebook's settings, or after exporting the whole
  notebook as a PDF.
- **Export: a PDF name of your own**
  ([#318](https://github.com/Joost-8/FineNotes/issues/318)). Type a name in
  the Export dialog and the export replaces the file the last one wrote
  under it (the button says Replace), so a link to it, or a copy synced to
  a drive, always shows the newest version. A file FineNotes did not write
  is never replaced. Left empty, every export makes a new file, as before.
- **Ask AI knows the PDFs in your tabs.** On a PDF's tab, "explain this
  slide" means the one in view; Ask can read the other pages of any tab.
  Ask opens in a window you can move and resize, every chat is kept in the
  AI chats folder, it can add and rewrite a notebook's outline, and each
  change it makes can be undone later from its row in the chat.
- **Transcription: its own model and service, and a fallback model**
  ([#265](https://github.com/Joost-8/FineNotes/issues/265)). Settings › AI
  › Transcribing picks the service and model for page transcription; a
  fallback model takes over when the first hits its rate limit. Automatic
  transcription now reads a page once you are done with it.
- **Report a bug** (Settings › Feedback and community, or the command):
  first searches the tips, settings and guide for what went wrong, then
  opens a GitHub form with the versions and device filled in.
- **E-ink screen**
  ([discussion #309](https://github.com/Joost-8/FineNotes/discussions/309)):
  a row in Settings › Writing for paper-like screens such as an Onyx Boox:
  bars and menus stop animating, and the screen has less to redraw. Auto
  (the default) turns it on for a known Boox.
- **Erase on hover with the S Pen**
  ([discussion #209](https://github.com/Joost-8/FineNotes/discussions/209)):
  Settings › Stylus side button › **Erase, also hovering**.
- **Home: hide items and choose what Simple look hides**
  ([#272](https://github.com/Joost-8/FineNotes/pull/272)). Each item's ⌄
  menu has "Hide from Home"; Sort › "Show hidden items" brings them back.
  The Simple look can bring back the left or right sidebar, the ribbon or
  the status bar, each on its own. A long press on Home starts picking
  several.
- **Help improve Grape: new terms and automatic sharing.** Shared items
  stay private; only Grape and the handwriting writer are released. Before
  a shared item is used, its label may be checked against its ink by
  Claude, an AI by Anthropic (only a picture of the ink and its text);
  training may run on Google Cloud in the EU. Everyone who shares is asked
  to agree again. The consent has a box, ticked by default, to send new
  practice lines and corrections as they are made; without it, FineNotes
  reminds you every 20 new items. Practice sheets are now drawn for each
  writer. See PRIVACY.md.

### Changed

- **Writing guides from ⋯ and More tools**
  ([#378](https://github.com/Joost-8/FineNotes/pull/378), thanks
  @koltensaccount): opened from there, Writing guides shows its options with
  an on/off switch, and stays open while you flip it.
- **One Style popover for a folder's colour and icon**
  ([#369](https://github.com/Joost-8/FineNotes/pull/369), thanks
  @koltensaccount): on Home, a folder's Style… holds its colours, the custom
  colour mixer and its icons, and the folder changes as you pick, so you can
  try several before closing it.
- **Search slides in and out**
  ([#377](https://github.com/Joost-8/FineNotes/pull/377), thanks
  @koltensaccount): the Search sidebar glides in with the page and the tool
  bar, as the Pages sidebar does, and the keyboard goes down as it closes.
- **Redrawn settings illustrations**
  ([#371](https://github.com/Joost-8/FineNotes/pull/371), thanks
  @koltensaccount): the undo, lasso and text-box gestures and the
  notebook-folder rows under Pages have new drawings.
- **Handwrite here resizes smoothly.** Dragging the block's bottom handle
  shows ready-made paper below the page, so the drag stays smooth; designed
  paper extends as plain paper, and closing the block mid-drag keeps the new
  height.
- **Grape remembers the words you correct.** Every word you answer about
  joins your word list: it is not underlined again, Beautify does not ask
  about it again, and the next reading keeps it.
- **Column sums** ([#277](https://github.com/Joost-8/FineNotes/issues/277)):
  a plus or minus per row is read, and ink beside the column no longer
  splits it.
- **A search result lights its own written word** and goes to it.
- **The Search button toggles the sidebar**, as the Pages button does.
- **Colour swatches that blend into the menu get a faint rim.**
- **Saves wait for the pen to rest 5 s**, so Sync keeps far fewer versions.
- **The pen-down paints its dot at once**, and the Input debug overlay
  shows pen-to-ink latency.
- **Zoomed-in pans on large Android and desktop screens** no longer redraw
  most of the page ([#298](https://github.com/Joost-8/FineNotes/issues/298)).
- **Paper picker, Home folders and the Settings back bar**
  ([#329](https://github.com/Joost-8/FineNotes/pull/329), thanks
  @koltensaccount): one ring on the chosen paper, folders that lift on
  hover, and the back bar stays at the top while settings scroll.

### Fixed

- **What's new shows in every folder.** Home with the side rail reopens in
  the last folder you used, and an update's card, with its thanks to
  sponsors, was drawn only at the top level; Tips › What's new did nothing
  there either. The card now sits at the top of Home in any folder.
- **Ink no longer vanishes when the notebook's file changes while you write**
  ([#273](https://github.com/Joost-8/FineNotes/issues/273)). When the file
  changed on disk before your newest strokes were saved (a sync landing,
  another app, or an older save read back), the notebook was replaced by
  the file. A real change from elsewhere is now merged with what you wrote.
- **Turning several pages quickly stays smooth** in long notebooks with
  writing ([#201](https://github.com/Joost-8/FineNotes/issues/201)), and the
  Input debug overlay reads a 120 Hz screen as 120.
- **Quick handwriting keeps its letters**
  ([#275](https://github.com/Joost-8/FineNotes/issues/275)): a letter
  started soon after the last one could lose its first strokes, and small
  handwriting could be flattened on iPads before iPadOS 26.2.
- **Search this notebook no longer lags on a big book**
  ([discussion #353](https://github.com/Joost-8/FineNotes/discussions/353)).
- **Pen colours and settings sync between devices**
  ([discussion #353](https://github.com/Joost-8/FineNotes/discussions/353)):
  settings synced from another device are no longer written over, and
  every swatch in a pen's colour row can be replaced, black included.
- **OCR leaves a page's own design alone**, and a PDF that crashed reading
  on the device is not read there again.
- **The Companion PDF no longer fails** with "circular structure to JSON".
- **S Pen side button** on tablets that report no hovering
  ([discussion #209](https://github.com/Joost-8/FineNotes/discussions/209)):
  holding the button and writing erases, and no Paste / Text box / Select
  all menu or selection handles are left on the page.
- **Android:** copied text boxes paste as text again, a FineNotes copy
  pastes back after leaving the app, and tool and bar drags no longer stop
  part-way.
- **Handwrite here** blocks keep callout and quote prefixes, grow without
  blanking mid-stroke, follow the scroll, keep the notebook toolbar's order,
  and take the pen pressure setting.
- **Home deletes a folder a notebook left behind.**
- **Finishing a practice sheet asks once whether you would share it**, as
  meant since Help improve Grape arrived.
- **Toolbar details** ([#336](https://github.com/Joost-8/FineNotes/pull/336),
  thanks @koltensaccount), the writing guides' and ruler's arrow on an
  upright bar, floating tool options clear of the Search sidebar, a page
  link that waits for the notebook's pages to load, Select all across its
  whole button, a selected snippet's slide from its action bar, and no
  error when pinching a selected picture.

## [2.10.0] - 2026-11-18

### Added

- **Thank you, sponsors.** When a release comes with new GitHub sponsors,
  Home's what's-new card thanks them by name, then everyone who sponsored
  before them. The heart opens the sponsor page. The README shows every
  public sponsor's picture.
- **Help improve Grape** (off until you turn it on). Under Learn your
  handwriting in Settings, you can share the handwriting you have already
  labelled (practice lines, corrected words, equations), so the next Grape
  reads more people's writing. You see every item before it is sent, can
  keep any of them back, stop at any time, and delete everything you shared
  from the server. Note names, where on a page anything was written and the
  rest of your notes are never sent. The
  [privacy notice](https://github.com/Joost-8/FineNotes/blob/main/PRIVACY.md)
  says what is kept and why.

- **Search results you can step through**
  ([discussion #112](https://github.com/Joost-8/FineNotes/discussions/112)).
  Search this notebook opens in a sidebar at the right of the page that
  lists every match, not every page: the words around it with the match
  marked, an icon for handwriting, a text box or a PDF's printed text, and
  the page. Tap one to go there; ↑ and ↓ (or the arrow keys and Enter) step
  to the previous and next, and the match being shown is ringed on the page
  and filled in the list. A PDF's pages join the list as they are read,
  also when their text was read before on this device. The list button
  beside ✕ brings back the original list of pages, and its sidebar button
  returns; the choice is remembered for every notebook.
- **Transcribe recordings with an online service**
  ([#211](https://github.com/Joost-8/FineNotes/issues/211)). Settings › AI ›
  Recordings › Transcribe recordings with: this device (as before), Groq,
  OpenAI, OpenRouter, Google (Gemini) or a server of your own, with your own
  key. The recording's Transcribe button then sends it there in one tap.
  Whisper models (Groq's default, `whisper-large-v3-turbo`) give a
  transcript with times, like the device's. A recording over the service's
  25 MB limit is sent in parts of up to ten minutes and joined again, so a
  long lecture no longer needs cutting up.
- **Try a gesture from its tip.** A tip for a gesture on the page (Circle
  to select, Scribble to erase, hold to snap a shape, the finger taps for
  undo and redo, pulling in a page and more) has Try it: a scratch page with
  a few lines of writing opens, with the tip's picture over it. Do the
  gesture and the ✓ fills; you are back where you were, and the scratch page
  goes to the trash. A gesture with a switch shows it in its tip, as Circle
  to select, Scribble to erase and Scribble to fill now do. The link to a
  tip moved behind the tip's ⋯.
- **Several boards in one board file**
  ([discussion #160](https://github.com/Joost-8/FineNotes/discussions/160)).
  A board file can hold more than one endless board, listed like pages, as
  in OneNote. The sidebar's first tab is Boards: a picture of each board's
  drawing, + to add one, the ⌄ to name, move, clear or delete it, and a
  drag to reorder. Tap a board to show it; each opens where you left it.
  Add board and Go to board are in the command palette, and search and the
  contents go to the board they found. A file with one board stays as it
  was. A file with several boards opens read-only in FineNotes 2.9.1 and
  older, which cannot show them, so nothing on it is lost.
- **A board inside a notebook.** Add page ends with Add board and its three
  papers (blank, dotted, squared): an endless board among the notebook's
  pages, marked ∞ in the sidebar.
  Tap it to show it on its own; tap any page to go back. Scrolling and
  Page Up/Down go past it, and a page added next to it takes a page's size.
  A notebook with a board opens read-only in FineNotes 2.9.1 and older.
- **Embed part of a board in a note**
  ([discussion #167](https://github.com/Joost-8/FineNotes/discussions/167)).
  Lasso something on a board (or any page) and choose Turn into › Frame to
  embed: name it, and `![[Mind map.notebook#Krebs cycle]]` in any note shows
  just that part, at the note's width. The embed link is copied for you, the
  name is filled in from your handwriting when the reader is on, and the
  embed follows the board as you write. A tap opens the board on that part,
  and Export to PDF of the note prints it. While the lasso is the tool,
  frames show as a thin outline with their name; tap the name to copy the
  link again, rename or delete it. `#page=3` still means page 3, and a name
  that is no frame still shows that heading of the note, as before.
- **Pens on the toolbar as buttons of their own**
  ([#211](https://github.com/Joost-8/FineNotes/issues/211)). In the pen's
  menu (the ⌄ after the pen types), Add to toolbar puts the pen type in hand
  on the bar, keeping its own colour and width as it does in the row. In
  Saved pens, the pin at the end of a row puts that saved pen on the bar,
  marked with a small star; a tap writes with it, as its key does. Customize
  toolbar has a New pen: drag it onto the bar to save the pen in hand there.
  A type on the bar leaves the pen's row, and once another pen is on the bar
  the pen's own button can go to Hidden, so a bar can hold just a ball pen
  and a highlighter. Hidden, or Remove from toolbar, takes a pen off again.
  The pen's own button keeps its own pen beside them: it shows that pen and
  a tap brings it back, also after a pinned highlighter.
- **Markdown in text boxes**
  ([discussion #107](https://github.com/Joost-8/FineNotes/discussions/107)).
  Pick **Markdown** in the Text tool's Style list, or paste Markdown into
  any text box and it switches by itself (one undo takes back both). The box
  reads Markdown as Obsidian writes it: headings, bold, italic, strikethrough, highlights, inline and
  fenced code, bulleted, numbered and task lists, quotes, rules, and links
  (`[[Note]]` and `[text](url)`). While you type, the box shows the
  Markdown; once you let go it is drawn formatted, on the page, in
  thumbnails and in exports alike. Tap a link to open it, or a task's box to
  tick it. Markdown pasted from a note looks as it did there. The text is
  stored as typed, so older versions show it as plain Markdown.

- **Turn pages with ← and →**
  ([#248](https://github.com/Joost-8/FineNotes/issues/248)). On a keyboard,
  → goes to the next page and ← to the previous one, whether pages run down
  or across, as Page Down and Page Up already did. The ? shortcut list
  shows them.
- **Ask AI reads your other notes, and can write one**
  ([#259](https://github.com/Joost-8/FineNotes/pull/259)). Ask AI can now
  search the vault, read a note or another notebook (as its transcriptions),
  follow the links to and from this notebook, and write a new Markdown note
  beside it (a summary, flashcards, to-dos) that links back. It never changes
  a note you have. Settings › AI › Ask AI can read: this notebook only, this
  notebook's folder (the default) or the whole vault; the same choice is a
  button in Ask's top bar. The search runs on your device. Show what each
  answer cost (off by default) puts an estimate under each answer. Claude
  Sonnet 5.5 is the default model. The setting Ask AI starts on the open
  page is gone: a chat starts with no page picked.
- **Present** (⋯ › Present) shows the notebook as slides: the toolbar and
  sidebar go, the page fills the screen and the laser pointer is in hand.
  → ↓ Space and Page Down turn forward, ← ↑ and Page Up turn back (a
  presentation clicker works), Esc leaves.
- **Alt-drag to duplicate.** Hold Alt (Option) while dragging a lasso
  selection to drag a copy and leave the original. One undo takes back both.
- **The S Pen's side button works on Android**
  ([#149](https://github.com/Joost-8/FineNotes/issues/149)). Hold the side
  button and write: the stroke erases, or does what Pen gestures sets the
  side button to. Thanks to @phfleitao.
- **Column sums**
  ([discussion #228](https://github.com/Joost-8/FineNotes/discussions/228)).
  Draw a line under a column of handwritten amounts: they glow, and a tap
  shows each amount read and the total; Write puts the total under the line.
  One line is a subtotal, two a total, and the total follows if you rewrite
  an amount. Turn it off in Settings with Add up columns of numbers.

### Changed

- **Export as PDF writes handwriting and paper as vector paths**
  ([#261](https://github.com/Joost-8/FineNotes/pull/261)), as Goodnotes does,
  not as a picture of each page. A 69-page handwritten notebook went from
  39.8 MB to 7.7 MB, exports faster, and stays sharp at any zoom. Ask AI's
  copy of a notebook gets smaller the same way.
- **Ask AI without a page, or a whole notebook as one PDF.** A question with
  no page picked now goes on its own instead of being refused. Past the
  10-page limit, the page picker offers the whole notebook as one PDF.
- **More colours in the bar with Dock tool options on**
  ([discussion #200](https://github.com/Joost-8/FineNotes/discussions/200)).
  With the bar along the top or bottom, the pen's widths are one button
  showing the width in use (tap it for all widths and the slider), as
  Goodnotes and Notability have it. The room goes to the colours: on an iPad
  in landscape the bar shows seven colours or more, the rest a swipe away. Full screen moves into ⋯ to make room, and the pen in
  hand always stays in view.
- **Curved and elbow arrows are drawn, as in Goodnotes.** With the Shape
  tool's curved or elbow arrow, draw the arrow as you would with the pen:
  it is plain ink while the pen is down, and on lifting it becomes a clean
  arrow that follows how you drew it. An elbow keeps every turn you made
  (an L, a Z, a U or a staircase), with its runs level and upright; a curve
  follows your stroke smoothly, and a straight stroke gives a straight
  arrow. A tap still places the default one.
- **A board embedded in a note shows its drawing**
  ([discussion #167](https://github.com/Joost-8/FineNotes/discussions/167)).
  `![[Mind map.notebook]]` used to paint the board's whole page, metres of
  mostly empty paper shrunk to the note's width. It now shows what is drawn
  with a little paper round it, the same cut Export as PDF makes; an empty
  board shows a short strip of its paper.
- **Each width preset keeps its own width**
  ([#210](https://github.com/Joost-8/FineNotes/issues/210),
  [#211](https://github.com/Joost-8/FineNotes/issues/211),
  [#247](https://github.com/Joost-8/FineNotes/issues/247)). Pick a preset,
  then move the slider or type a width: that preset changes and the others
  keep theirs, for each pen type and for the eraser's three sizes. The pen's
  More widths shows the same three presets as the pill. The reset button
  puts them back to the defaults. An eraser size you set no longer goes
  when you pick another size or switch to the pen.

### Fixed

- **Smoother page turns** in notebooks whose pages run across
  ([#201](https://github.com/Joost-8/FineNotes/issues/201)). The pages
  either side are drawn ahead while the page rests, and a turn repaints the
  screen about a third less often. The Input debug overlay now shows the
  last scroll or turn (`run=`): frames drawn, frames missed, the slowest
  frame and how often the whole page was repainted.
- **Typing into the calculator stays in the calculator.** A letter or a
  digit typed there no longer also picks a tool or a saved pen, and its
  arrows move its cursor only. Arrow keys in Customize toolbar move the
  button without scrolling or turning the page.

- **P and H bring back each pen's own colour and width**
  ([#226](https://github.com/Joost-8/FineNotes/issues/226)). After a small
  red ball pen, H gave a highlighter in that red and width; now it brings
  back the highlighter as you left it, as tapping it does. And with the
  highlighter picked on the bar, P did nothing: it now goes back to the pen
  you used last. Holding the key works the same way. With pens pinned to
  the toolbar, a key goes to the pen's own button, as a tap there does: a
  saved pen's 1–8 marks its pinned button rather than the pen's, H a pinned
  highlighter's, and P the button of the pen you wrote with last. Diagnostics now also
  list the last keys pressed on the notebook and why any were left (typed
  text is never listed), and the input debug overlay shows them.
- **Pasting a photo on iPad**
  ([discussion #112](https://github.com/Joost-8/FineNotes/discussions/112)).
  Paste, from holding a finger on the page, now takes a picture in any
  format the clipboard offers, HEIC included. Where iPadOS keeps the copied
  picture from FineNotes altogether, it says so and points to Insert image ›
  Photos instead of "nothing to paste". A paste with the keyboard also takes
  a photo that comes without a type.
- **Several pictures at once**
  ([#211](https://github.com/Joost-8/FineNotes/issues/211),
  [discussion #112](https://github.com/Joost-8/FineNotes/discussions/112)).
  Insert image › Photos lets you pick several pictures in one go, instead of
  one per tap. They are placed side by side on the page in view, as one undo
  step.
- **A written answer stays on the page.** Write answer after an "=" near
  the right edge wrote the answer past the page. It now shrinks a little to
  fit after the "=", or, when it is too long for that, goes on the line
  below, starting under the sum.
- **Customize toolbar says why New pen does nothing with Essentials on.**
  Essentials keeps the bar's layout, so New pen cannot add a button. Trying
  it now marks the Essentials switch (a ring and a dot, and a short shake),
  whose name reads "Turn off Essentials to add a pen".

- **A tapped word is the word you tapped** (FineNotes#202). On a line with a
  sum, or with two words written close together, the word check could tie
  every word to the ink of the word before it: tapping "This" offered
  "another". Each word now gets the strokes Grape (handwriting recognizer
  model) read it from, not a guess from the gaps in the ink. The same goes
  for Correct, for what lassoed ink says, and for what a search lights up,
  and five times as many words can now be underlined or corrected at all.
- **Calculation notes: a fraction keeps its small marks** (FineNotes#178).
  "7·2 over 3 =" with a short "=" lost the raised dot and the bar of a
  crossed 7, and was read as 72 over 3.
- A notebook moved to a new window (Move to new window) no longer lags or freezes while the main
  window is covered: the page, pen, sidebar, menus and text boxes now work from the window the
  notebook is in, and it keeps working when moved back (FineNotes#199).
- **No grey above or below a page a double tap filled.** With pages running
  down, a double tap fills the screen's width with the page, but scrolling to
  the top still showed a grey band above page 1, and one below the last page
  at the end ([discussion #43](https://github.com/Joost-8/FineNotes/discussions/43)).
  Now the page stops at the screen's edges there, as at its sides. Zoomed out
  to the whole page, the margin around it stays. The gap between pages stays
  too; Join pages in Notebook settings closes it.
- **A lasso's Screenshot is the area you drew**
  ([FineNotes#210](https://github.com/Joost-8/FineNotes/issues/210)). It
  used to grow or shift to the ink the lasso picked up; now ink that sticks
  out of the loop is cut at its edge. Ask AI about a selection sends the
  same area. Once the selection is resized, the picture follows its frame.
- **Pen settings and Pen gestures fit an iPad Split View pane**
  ([FineNotes#210](https://github.com/Joost-8/FineNotes/issues/210)). Opened
  from the pen in hand, the second page of the pen menu hung off the pane's
  left edge. Every toolbar popover now stays inside the view, however narrow.
- **Other plugins' editors work with FineNotes on**
  ([#227](https://github.com/Joost-8/FineNotes/issues/227)). Plugins such as
  Kanban and True Recall that ask Obsidian for its Markdown editor got an
  error and lost their editors; FineNotes now leaves those calls to Obsidian.
- **A synced notebook is never overwritten by a mix of two versions**
  ([#246](https://github.com/Joost-8/FineNotes/issues/246)). When a notebook
  changed on disk while it had unsaved changes, Obsidian merged the two as
  plain text, which could make a notebook that does not open; FineNotes then
  saved that over the good one. Obsidian no longer merges notebooks, and a
  notebook whose load is held is never saved.
- **Squared, dotted and lined paper runs on across joined pages.** Where two
  joined pages met, the grid restarted with a strip and a whole square.
- **The whole-stroke eraser leaves no highlighter edges.** A broad
  highlighter's edges stayed on the page until it was repainted.
- **Customize toolbar's menus.** A press outside a tool's menu closes just
  that menu, and a tap on the same tool again closes it.
- **A written answer's 4 is a 4**
  ([#253](https://github.com/Joost-8/FineNotes/issues/253)). On the symbol
  practice sheet, a stroke that reached into the next line (the upright of a 4) was left out, so calculation notes wrote it as an L.
- **Every tip's Show me works from Home**
  ([#245](https://github.com/Joost-8/FineNotes/pull/245)). Most did nothing
  there; they now bring a notebook forward first, or say one is needed.

## [2.9.1] - 2026-11-10

2.9.0's What's new card on Home had a bug and was incomplete: it could
ignore taps on its X and its pictures, and it showed three of that
release's features and left out the rest. This release fixes the card and
shows all of 2.9 again, also to anyone who already closed it.

### Fixed

- **Home's What's new card could ignore clicks.** When Home redrew itself
  between a press and its release (while it was still reading notebooks,
  say), the card was taken off the page and put back, and neither its X nor
  its pictures got the click. The card now stays in place while Home redraws.

### Changed

- **What's new shows all of 2.9.** The card comes back once with eight
  pictures: the looks, a sum that glows and its maths card, putting a graph
  on the page, solving for x and the lasso's lighter menu, which 2.9.0's
  card left out, and then curved and elbow arrows, things lining up as they
  move, and Lock fit to width. The five new pictures are under Tips too.
- **Tidier pictures in Tips.** The printed pages in the pictures are set
  in letters of one size (words used to be stretched or squeezed to fit, and
  looked bold and thin by turns). "Fix a misread word" writes the word its
  menu corrects, and "Screenshot any patch" shows the camera in the lasso's
  own pill, clear of the text, and copies print, not handwriting.
- **Tool options inside the bar**
  ([discussion #43](https://github.com/Joost-8/FineNotes/discussions/43)).
  With Dock tool options on and the bar along the top or bottom, the pen's
  widths and colours sit in the bar itself, after the tools, as in Goodnotes.
  The buttons that fold first go into ⋯ to make room. Where there is too
  little room, the options keep a row of their own.

## [2.9.0] - 2026-11-09

### Added

- **Things line up when you move them.** A selection, picture or sticky note
  snaps to the edges and centres of the shapes and objects on the page, with
  thin red guides.
- **Two kinds of arrow in the Shape tool, as in Goodnotes:** curved and elbow.
  Drag the dot in a line's middle to bend it through a smooth curve, or a pill
  on an elbow to slide that run sideways.
- **Lock fit to width**
  ([discussion #43](https://github.com/Joost-8/FineNotes/discussions/43)).
  A new check in the notebook's ⋯ panel: after a double tap fits the page
  to the width, a finger no longer moves the page sideways at all. With
  pages across, a sideways swipe still turns the page. Off, as before, a
  sideways pull stretches the page and it springs back, as in Goodnotes.
  Pinching still moves it either way.
- **A recognised sum glows, and a tap opens its maths card** (FineNotes#178).
  When a line ending in "=" is read as maths, its ink glows in the accent
  instead of a chip appearing over it; a part Grape was unsure of gets a
  dotted line. A tap on the glow opens a card with the reading typeset (tap
  it to fix the reading), the answer as a fraction or a decimal, and Write,
  which writes a fraction stacked over a bar. Along its foot: turn the sum
  into a typed equation, copy its LaTeX, or not maths.
- **A doubtful character offers what else it may be** (FineNotes#178). Each
  character Grape was unsure of, or that its word model changed, is dotted on
  the page and in the card; a tap shows Grape's other guesses ("2 · Z · z")
  and ✎ to type it. A pick works the sum out again and is kept as a
  correction for Learn my handwriting, as is a reading accepted with Write or
  a typed equation. A tap outside the card closes it and the sum keeps
  glowing; undoing the answer or the equation brings the glow back.
- **Powers, log bases, mod and brackets with a letter in calculation notes**
  (FineNotes#178). A small digit raised after a number is its power
  ("9²" is 81); a logarithm with its base written low ("log₂ 8") uses that
  base; "17 mod 5" works however the spaces were read; and a sum in one
  letter is expanded ("(2x+4)(4x+1)" offers 8x²+18x+4, written with its
  powers raised).
- **Solve an equation by asking for its letter** (FineNotes#178). Write
  "x =" under an equation in x (or after it on the same line) and the card
  offers its solutions ("2x+3=7" gives x = 2; "x²=9" gives x = −3 or 3).
- **The maths card's corrections are clearer** (FineNotes#178). Picking the
  character that was read confirms it and takes its dotted mark away; a
  short line says what the dotted characters are ("Not sure:") and what to
  pick ("Which did you write?"). Typing the reading opens a dialog that rises
  above the keyboard and shows the sum typeset as it is typed.
- **A check-for-updates button on Home,** left of search. It grows into
  "Update to x" when a new version is out, and the daily check updates it
  live.

### Changed

- **A lighter lasso bar and menu.** Nothing stands in both any more. The
  bar keeps the colour, Copy, Duplicate, Delete and the handles' switch;
  Cut moved to the ⋯ menu, whose top is now a tray of four: Cut, Paste,
  Screenshot and Copy style. Delete, Copy and Duplicate left the menu, and
  a picture's menu lost its second Crop. What the ink can become (Ask AI,
  Correct, Turn into) is one group, then Flip.
- **Smoother bars.** The lasso's bar rises from the selection and fades
  away when it goes; its menu and colour panel grow from the button they
  hang on and shrink back into it; Turn into slides its rows in and the
  menu glides to its new height. Buttons show a press at once, with the
  Pencil too. The table's bar, the audio player, the recording pill and a
  few more now arrive the same way instead of appearing from nothing, and
  hovering or picking something in a popover, a dialog, the page sidebar
  or Home eases instead of snapping. With Reduce Motion on, none of it
  moves.
- **Looks reach further.** Paper marks what is chosen with an ink outline
  instead of the accent; Fluent with its neutral well; Brutalist and Retro
  box it as thickly as everything else; Material uses a tonal fill. Glass
  keeps the tool bar readable over the desk. The lasso's dark bar and menu
  follow each look (Soft's light, Brutalist's thick line, Retro's mono
  face and inverted press).
- **The simple look is off for new installs,** and offered as a live switch in
  a redrawn Welcome. Anyone already using it keeps it.
- **Themes for FineNotes' own bars, menus and dialogs.** Settings → Look
  has two menus: a style (Default, Glass, Material, Fluent, Paper,
  Brutalist, Soft, Retro, Compact) and colours (Match Obsidian, Nord,
  Catppuccin, Dracula, Rosé Pine, Gruvbox, Solarized, Tokyo Night,
  Everforest, High contrast), each in light and dark. Your pages, your ink
  and the rest of Obsidian stay as they are. Two commands step through
  them: "Look: next style" and "Look: next colours". Translated into every
  language. Customize toolbar has them too, as two rows of chips under
  Hidden, so a look is tried on the bar it changes; Reset takes it back.
- **The top of FineNotes' settings reads as one list.** Look and Simple
  look use the section headers' text and spacing, with quieter menus and a
  smaller switch, so every name on the left sits the same distance apart.
- **A PDF's own contents come with it**
  ([discussion #185](https://github.com/Joost-8/FineNotes/discussions/185)).
  Importing a PDF, as a new notebook or into one, reads its outline (the
  bookmarks a PDF reader shows beside it) into the Contents tab: chapters,
  sections and parts, each on the right page and at the right spot. A notice
  says how many entries came in, with Undo. Everything stays editable.
- **Chapters in the contents.** Entries now nest up to three levels: a
  chapter holds the sections after it, across pages, and folds them away.
  An entry's ⌄ menu has Indent and Outdent; its own sections move with it.
  The order never changes: the contents still follow the pages. A long
  contents, such as a textbook's, opens with its chapters folded.
- **Chapters of their own.** The folder-plus under the Contents tab makes a
  chapter that is only a name, standing before the page you are on, so
  pages can be grouped without giving a page up to the chapter's title.
- **Drag entries in the contents.** Press an entry and move it (hold first
  with a finger): its pages and everything inside it go with it, in one
  undo. Moving sideways while dragging sets how deep it sits.
- **Previews of a long notebook show its chapters, not its first pages.**
  The preview that opens over a notebook link, which scrolled through every
  page, and the page strip in Home's preview, which showed the first 12, now
  show the first page and the pages the notebook's contents and bookmarks
  point to: chapters first, then bookmarked pages, then the rest of the
  contents, spread through the book when there are more than fit (9 pages
  in a link's preview, 12 in Home). Two places are always kept for
  bookmarks, and places left over show the notebook's first pages. Each
  page is labelled with its number and its line in the contents, and a
  bookmarked one carries its ribbon; a link's preview ends with a +N that
  opens the notebook. A shorter notebook shows every page, and
  `![[Physics.notebook]]` in a note still shows every page.
- **Pen width buttons are level bars with the pen's own ends,** as Goodnotes
  draws its widths; calligraphy's rise to the right.

### Fixed

- **Slides fill the screen with pages across**
  ([discussion #43](https://github.com/Joost-8/FineNotes/discussions/43)).
  Each page now fits the screen on its own, as in Goodnotes: a lecture slide
  next to a portrait page used to open at two thirds of the screen, because
  every page was fitted to the tallest one. Turning to a page of another
  shape fits that page. A 16:9 slide, wider than the screen, keeps only a
  thin margin at its sides, as in Goodnotes, instead of a wide band of desk.
- **A double tap on a slide shows the whole slide**, as large as fits and
  centred, instead of filling the width and cutting off its foot. Portrait
  pages still fill the width.
- **Click the pen's side button for the eraser** (FineNotes#149). On Android,
  holding an S Pen's button while writing does not reach FineNotes. Settings →
  Pens and shortcuts, **Side button click**, now has **Switch to the eraser**:
  a click with the pen just above the page takes the eraser, another goes back
  to the tool you had.
- **Fast, small writing no longer wobbles on newer iPads**
  ([#179](https://github.com/Joost-8/FineNotes/issues/179)). On some iPads
  the Pencil's position arrives rounded to the screen's pixels, which made
  quick strokes zigzag slightly. FineNotes now recognises this and steadies
  the ink as it does on older iPads, without stabilization's delay. The
  end of a stroke also no longer shifts as the pen lifts.
- **Calculation notes read a raised dot as times, and fractions**
  (FineNotes#178). "3·3 =" offered nothing, because the dot was read as a
  decimal point; a fraction such as 3×2 over 7 was read as 3×2. A dot
  halfway up the digits is now times and a dot on the baseline stays a
  decimal point; a bar with a number over and under it is a fraction, and the
  answer goes level with the "=". A dash with a dot over and under it is ÷.
  A crossed 7 beside the dot no longer hides it, a number read as look-alike
  letters next to it ("Zo" for 20) counts as that number, and the first
  stroke of a × is no longer taken for a power.
- **Tips.** The lightbulb on Home opens moving pictures of what is easy to
  miss, ordered by what helps most: pen gestures, cover tape, tapping your
  writing to hear it, and more. The first two pen gestures can be tried right
  there.
- **What's new is on Home.** After an update a card shows the highlights in
  pictures; nothing opens by itself. A dot on the toolbar's Home button waits
  for anyone who goes straight to a notebook.
- **A way back from the simple look, always in sight:** a switch at the foot of
  Home's folder rail.
- **The scanned-page reader no longer asks to be downloaded again after an
  update or a vault sync.** Its files were looked for once, when FineNotes
  started; if sync was still bringing them in, the download was offered and
  the files that arrived a moment later were not used until a restart. Now
  the folder is looked at again while pages wait, and nothing is offered
  while part of the model is still arriving.
- The AI menu in the tool bar scrolls when it does not fit below the bar,
  instead of running off the screen, in full screen too.
- **A double tap fits the width with pages across too**
  ([discussion #43](https://github.com/Joost-8/FineNotes/discussions/43)).
  It made the page cover the screen, which on an iPad left it a little wider
  than the screen, so it could still be moved sideways.
- **An elbow arrow bends on its own when you drag its end,** along the longer
  direction first, and one lying straight bends as soon as the end leaves
  its line. One you slid into a Z or U keeps that shape.
- **Longer languages fit.** The pen settings popover, the ⋯ panel and menus
  wrap long names instead of cutting them off, spilling or breaking mid-word.
- **The AI menu** always stays in the room below the bar.

## [2.8.3] - 2026-11-06

### Added

- **Typed equations**
  ([discussion #166](https://github.com/Joost-8/FineNotes/discussions/166)).
  The Text tool's Σ switch makes a tap place a formula: type it in LaTeX,
  see it set as you type, and ✓ puts it on the page, drawn as math in the
  text's colour. Tap it again to edit; the lasso moves, scales and colours it.
- **New text box handles, and text boxes turn.** A selected text box moves
  when you drag the box itself; a pill on each side sets its width (the text
  rewraps and the height keeps following it), a square on each corner scales
  the box and its text together, and a knob below turns it, catching every
  15°. While typing only the two pills show. Turning a lasso selection now
  turns the text boxes in it too.
- **Type the line spacing** (FineNotes#164). Beside Tight, Normal, Roomy and
  Wide, the template picker shows the spacing in mm; type any value from 2 to
  30 mm, or step it by half a mm.
- **The margin's spacing** (FineNotes#164). The Margin popover shows the
  pitch of a lined, grid or dotted margin in mm, to type or step.

### Fixed

- **A page margin's lines now continue the page's** (FineNotes#164). On a
  ruled, squared or dotted page the margin takes the page's spacing and its
  lines are level with the page's, whatever the spacing; before, it kept its
  own. A PDF page's margin keeps the margin paper's own spacing.
- A spacing that matched none of the steps reopened in the template picker
  as the nearest step, and was changed to it on Apply. It is kept as it is.
- **Snap to PDF text, as a switch.** The highlighter's options have a new
  switch beside Straighten lines. Off, the highlighter draws freehand on a
  PDF's text too, straight or free, which marks equations and formulas
  that the text snap breaks into pieces (FineNotes#159).

### Fixed

- **The highlighter takes a whole equation.** On a PDF, the text snap now
  treats a formula as one line: a fraction's top and bottom and a sum's
  limits belong to it, so a highlight over an equation is one band instead
  of scraps at different heights (FineNotes#159). This holds for formulas
  made in Word or MathType too, which a PDF draws a font at a time
  (brackets, then letters, then digits): pieces join by where they stand on
  the page, not by the order they were drawn.
- **The whole-stroke eraser takes a highlight it touches.** It took a
  stroke only near its centre line, so rubbing over a wide highlight (a
  snapped one is as tall as the text) away from its middle left it there.
  Now touching the ink is enough, as with the standard eraser
  (FineNotes#159).
- **Handwritten sections in ordinary notes**
  ([discussion #167](https://github.com/Joost-8/FineNotes/discussions/167),
  thanks [@mantomat](https://github.com/mantomat)). `![[Physics.notebook]]`
  in a note now shows every page of the notebook, one under the other, not
  only the first; `![[Physics.notebook#page=3]]` still shows one page. A tap
  on a page opens the notebook at that page, and Back returns to the note.
  The new command **Insert a new notebook here** makes a notebook named
  after the note, without a cover, embeds it at the cursor and opens it.
- **Embedded notebooks in Export to PDF.** A note exported with Obsidian's
  Export to PDF now prints the pages it embeds, in light paper; before, they
  came out blank. A page is never cut across two sheets.
- **Home search finds pages inside notebooks.** Under the matching
  notebooks, Pages lists the pages that hold the words (transcriptions, text
  boxes, handwriting read on the device, a PDF's text), one snippet each; a
  tap opens the notebook on that page with the words lit.
- **Notebooks in Obsidian's sidebar.** A Notebooks view sits beside Files,
  Search and Bookmarks in the left sidebar: your folders with only the
  notebooks in them. A tap opens a notebook, a right-click or long press
  gives Obsidian's own file menu, and its buttons open Home or make a
  notebook. Closed, the command "Show notebooks in the sidebar" brings it
  back.
- **Select PDF words by dragging** (FineNotes#164). Hold the right mouse
  button on PDF text and drag: every word from there to the pointer is
  selected, and Copy appears when you let go. With a finger or the Pencil,
  hold on the text, then drag.
- **Freehand cover tape** (discussion #160). The tape's options can lay a
  tape along the path you draw, as a smooth curve, instead of a straight
  strip.
- **Tape that snaps to text** (FineNotes#164). A magnet in the tape's
  options: dragged over a PDF's text, a straight tape covers each line it
  runs over.
- **Snap to PDF text, as a switch** (FineNotes#159). The highlighter's
  options have a switch beside Straighten lines. Off, the highlighter draws
  freehand on a PDF's text too.
- **Type the line spacing** (FineNotes#164). Beside Tight, Normal, Roomy and
  Wide, the template picker shows the spacing in mm; type any value from 2 to
  30 mm, or step it by half a mm. The Margin popover does the same for a
  lined, grid or dotted margin.
- **The Shape tool's colour and line panels**, as the selection bar's: a
  colour disc with Fill and its opacity, and a line panel with None, solid,
  dashed or dotted lines and their width.
- **A tap inside a closed shape picks it up**, not only a tap on its line.

### Changed

- **Home, redesigned around your notebooks.** In the simple look a folder
  rail on the left lists Home and your folders; drop a notebook on a folder
  to move it there. Every notebook with a cover shows that cover as you
  designed it, and a PDF notebook its first page. Continue shows the
  notebook you read last with the page you left it on, and **Recent** under
  it the six before. One tap on a cover shows a preview beside the covers
  (its pages, folder, size, Open and ⋯); a double tap opens it. The rail can
  be put away, and opens as a drawer on a narrow Home. The sort menu has
  **Notebooks only**.
- **Home shows every file in a folder, not only notebooks.** Notes, PDFs,
  pictures and any other file sit beside the notebooks; tapping one opens it
  in Obsidian, and its ⌄ menu renames, moves or deletes it.
- **Home opens at once** (FineNotes#146). PDF covers and what Home knows of
  each notebook are kept on this device, so Home shows them straight away
  instead of reading every notebook again.
- **Every pen in view** (FineNotes#164). The pen row in the pen's options no
  longer stops at four with an arrow: every pen always shows, and the colour
  row beside it gives way instead.

### Fixed

- **The highlighter takes a whole equation** (FineNotes#159). On a PDF, a
  formula is one line to the text snap: a fraction's top and bottom and a
  sum's limits belong to it, so a highlight over an equation is one band
  instead of scraps. This holds for formulas made in Word or MathType too.
- **The whole-stroke eraser takes a highlight it touches**, not only near
  its centre line, so wide highlights come off (FineNotes#159).
- **The highlighter shows on dark paper**, such as black templates and navy
  covers.
- **The font list always scrolls** (FineNotes#165). The first time it was
  opened in a notebook tab it could stop after the first font on the
  computer, with no scrollbar.
- **A page margin's lines continue the page's** (FineNotes#164), whatever
  the spacing; before, it kept its own. A spacing that matched none of the
  steps is no longer changed to the nearest one on Apply.
- **Alt-drag zooms again** with the Zoom box on; only the Magnifier in hand
  draws the box's target.
- **A notebook opened from Home fills the screen**, even with Obsidian's
  "Stack tabs" on.
- **Everything in your language.** What was added since 2.8.0 (reading
  scanned PDF pages, boards, deleting from Home, free page edges and more)
  showed in English whatever the interface language, and so did this
  release's new texts; they are now in all 42 languages.

## [2.8.2] - 2026-11-05

### Added

- **Type inside a shape** (discussion #148). Tap a closed shape to pick it up,
  then tap it again (or double tap it with a finger) and type: the text is
  centred, in the shape's colour, and wraps inside it, and the shape grows
  taller as the text needs. Tap the text later for the text bar. Works for
  rectangles, circles and ellipses, triangles, diamonds, polygons, stars and
  rounded rectangles, drawn by snapping or with the Shape tool.
- **What a shape holds moves with it** (discussion #148). Moving, turning,
  duplicating, copying, cutting or deleting a shape you picked up on its own
  takes its text and the ink written inside it along, whether you wrote the
  ink first or drew the shape first.
- **A colour panel and a line panel for selections.** The selection bar's
  colour is now a disc that opens the colour picker; for a shape it also has
  a Fill switch and the fill's opacity. A second button opens the line panel:
  None (for a filled shape), solid, dashed or dotted, the width on a slider,
  and the corners and arrowheads that were in the "…" menu.
- **Arrows between shapes can be picked up.** Tap the arrow joining two linked
  shapes with the lasso to change its colour, line, width and arrowheads, or
  delete it.
- **Wider margins and free page edges** (discussion #143). A page's margin can now
  be as wide as the page itself (the slider stopped at 60 %). And a new check in
  a notebook's ⋯ panel, Free page edges, lets pages across scroll freely when
  zoomed in, past the page edges and the notebook's ends, instead of stopping at
  the page being read.
- **Edit points on curved shapes.** Every curved shape has handles along its
  outline; dragging one bends the shape smoothly.
- **Home: All notebooks folds away** behind a caret, remembered on each device.

### Fixed

- **Stacked tabs scroll smoothly** (#147). With FineNotes on, scrolling
  Obsidian's stacked tabs sideways jumped and snapped between tabs, even with
  no notebook open.
- **The S Pen's side button erases on Android** (#149). Holding the side button
  while writing now does what Stylus side button says (erase, lasso, move the
  page) on Samsung tablets.
- **Home with many PDFs** (#146). PDF covers are drawn two at a time, only once
  they are on screen, so a library full of PDFs no longer slows down or crashes
  the app.
- **The calculator's cursor** stands inside fractions, powers and roots, keeps
  digits together, and ⌫ takes back one visible thing at a time.
- **The eraser's pill** shows its mode titles only along the top or bottom of
  the screen; at a side it shows icons alone.

## [2.8.1] - 2026-11-04

### Added

- **A Notebooks button on the empty tab.** After closing the Home tab, the
  empty tab now offers Notebooks first, which opens the library in that tab,
  so you no longer need the command palette to get back.

### Fixed

- **Correct finds the word you picked.** Lasso a word and choose Correct, or
  hold a finger on it, and FineNotes now opens the card for the word under
  your ink even when its reading and its ink do not split into the same
  number of words, which is most lines of real handwriting. Before, such a
  line gave "no handwriting word there", or another word. The underlines are
  unchanged: they still only go on words whose ink is known exactly.

## [2.8.0] - 2026-11-04

### Added

- **FineNotes in your language.** Settings → Language offers the 43
  languages Obsidian itself comes in, each named in its own language, and
  follows Obsidian's language unless you pick another. Menus, buttons,
  tooltips, dialogs, notices and settings change; your notes and
  handwriting never do. A language's words download once (about 200 KB) and
  then work offline; after a change, **Relaunch** shows it everywhere.
- **Home: your notebooks as covers.** The library icon (left bar, and the
  file explorer's bar) opens Home in a tab of its own that stays: every
  notebook as a cover, folders as coloured tiles with an icon you choose,
  a Continue row showing the page you were on, Favorites (a star on every
  notebook and folder), search, grid or list, sort, and pick several to move,
  star or delete. Drag a notebook onto a folder; pull down to refresh. Each
  one has a ⌄ menu (Rename, Duplicate, Export as PDF, Move; folders: colour,
  icon). **New** makes a notebook, a board, a notebook of a PDF's pages or of
  one picture, imports from another app, or makes a folder; a PDF's first
  page is its cover. A notebook opens in a new tab, so Home stays. Its gear
  opens FineNotes' settings.
- **Simple look.** Hides Obsidian's title bar, status bar, left ribbon and
  sidebars and keeps the tabs, so FineNotes looks like an app of its own. On
  for a new install and for a vault that updates, with a note shown once and
  an Undo in it to go back to the original. One switch, at the top of FineNotes'
  settings and in a notebook's settings; the command "Simple look" too.
- **Home shows an Update button** when a newer FineNotes is out.
- **A Home button on the notebook's toolbar,** next to the page sidebar button;
  Customize toolbar moves or hides it.
- **A Home note for a new install** opens the library; delete it whenever
  you like. The welcome notebook now points at Home.
- **Choose the OCR model.** _OCR model_ (Settings, Pages and notebooks, under _Read scanned
  PDF pages_) has three choices. **Fast** is the default and what you have now: no
  change. **Accurate** (PP-OCRv6 small, 40.5 MB in all, about 2.3 times slower per page)
  reads 151 of the 171 labels of the test lecture exactly, against 147. **Most accurate**
  (PP-OCRv6 medium, 95.9 MB, desktop only, about 8 times slower than Fast) is kept on that
  computer outside your vault, so it never syncs to an iPad. The detector is shared:
  switching downloads only the reader that is missing, keeps the others, and takes effect
  without restarting Obsidian; pages are read again with the model you pick. Each reader has
  its own confidence thresholds, so none of them keeps scribbles in the scribble test.
  The trash button beside the setting removes the models you are not using, and the folder
  of an old version. Measurements and thresholds: [docs/OCR.md](docs/OCR.md#choosing-a-model).
- **Text inside the pictures of PDF pages is read too.** A lecture PDF has a text
  layer, but the labels in its figures ("Bladder", "Pubic bone") are pixels and
  could not be searched. FineNotes now finds the pictures from the PDF's own
  drawing operators, reads only inside them (never the text the page already
  has), and a page with no picture worth reading costs nothing and is remembered
  as such. Only when the reader model is already on the device; it never causes
  the download to be offered. _Also read text inside figures_ (on by default,
  under _Read scanned PDF pages_). The cache sidecar is now format 2: pages
  read before are read again. A picture behind the text (a slide background, a watermark) is
  skipped unless it has content beyond the text, lines the reader was unsure of are read a second time, circled step numbers become words of
  their own, a word misread as a near neighbour of a word in the same PDF ("Extemal") is corrected, and
  the setting takes effect without reopening a notebook. Details and measurements:
  [docs/OCR.md](docs/OCR.md).
- **Scanned PDF pages are read on your device.** A PDF page that is a picture
  of printed text (a scan, or a scan with only a page number on it) now gets
- **Scanned PDF pages are read on your device.** A PDF page that is a picture of
  text, and the labels inside the pictures of pages that have text, now get
  search, the text-snapping highlighter and Copy text, as PDFs with real text
  do: press and hold a word, or right-click it, to select it. It happens by
  itself for PDFs open in a notebook, the page in view first, then its
  neighbours, then the rest while you are not writing. The first time a page
  needs it you are asked which reader to download, with what each costs: Fast
  (23.7 MB, recommended), Accurate (40.5 MB, about 2× slower per page) or, on a
  computer, Most accurate (95.9 MB, about 8× slower, kept off your vault).
  Nothing downloads before you agree. A ring turns beside the page counter
  while pages are read. _Scanned pages_ in the AI menu switches it off and on;
  pages already read are kept per PDF in the plugin folder (`ocr`), so they sync
  and are never read twice unless you choose _Re-read scanned pages of this PDF_
  or a different reader. Printed text only; messy handwriting is left alone.
  The readers are PaddleOCR on ONNX Runtime Web in a background worker, on
  iPhone, iPad, Android and desktop. Details and measurements:
  [docs/OCR.md](docs/OCR.md).
- **Ask AI on an empty lasso.** A lasso drawn round nothing offers Ask AI
  about that patch of page beside Screenshot, while an AI service is set up.
- **Dock tool options on every side.** With the tool bar at the left or
  right, the options pill docks as a column beside it and the page starts past
  it. While it is on, the pill rests by the bar wherever the bar is, and goes
  back to where it was when it is off. Docked beside a bar at a side it shows
  every pen type, all the widths and the colours in one column of four, the
  rest a swipe away.

### Changed

- **Yellow paper is yellower.** Pages that had the pale fill still read as
  Yellow Paper.
- **A side tool bar is bigger and scrolls.** Its buttons are 48 px and shrink
  no further than 40 before the bar scrolls; the end with more beyond it fades
  and a thin thumb shows. Customize toolbar scrolls the bar with a scroll bar
  of its own, its tray scrolls when it is taller than its room and sits
  further from the bar, and the tool's pill is put away while it is open.
- **The eraser's mode, layer and Clear page, and the text pin, are icons.**
  Their names are their tooltips, so the pills take no room for words.
- **A zoomed-in page of a row rests flush.** No strip of desk stays beside it
  after a swipe; a pull past the edge still stretches and springs back.

### Fixed

- **"The download arrived damaged" for the OCR model.** GitHub serves small text files
  compressed and counts a byte range in compressed bytes, and jsDelivr sends the WebAssembly
  file brotli-compressed even when asked not to. Downloads now ask for no compression, a
  range whose total is not the file's size makes the download fetch that file once in one
  piece, and the readers and the WebAssembly file are release assets of the templates repository, like the voice models.
- **A language that would not load.** A build made between releases asked GitHub for
  its words under a version tag that did not have them yet, so Spanish stayed
  English after a relaunch. It now takes them from the main branch when the
  tag has none.
- **More tools scrolls.** A bar with most of its tools moved into More tools
  made a menu taller than the screen, and its last rows (and Customize
  toolbar) could not be reached. The menu now keeps to the room beside its
  button and scrolls inside it, on a computer and a tablet alike.
- **The page sidebar no longer shrinks a zoomed page.** Opening it narrows
  the pane, and a page zoomed in shrank with it, a lot in a notebook that
  mixes wide slides with narrow pages. The page now keeps the size it has;
  closing the sidebar gives the same view back.
- **A language that would not load.** A build made between releases asked GitHub for
  its words under a version tag that did not have them yet, so Spanish stayed
  English after a relaunch. It now takes them from the main branch when the
  tag has none.

- **Colours on dark pages show what lands.** The colour picker, the text,
  fill, border, shape and Fill tool colours, the lasso's ink colours and a
  table cell's colours show each colour as the dark page shows it (a
  highlighter's as a highlight shows), as the pen's swatches already did.
  What is picked is still the true colour.
- **The eraser's ring reads on any paper.** In the size preview and on the
  page it is a dark ring in a white halo, visible on dark pages too.
- **A fill no longer pokes out past its outline.** It is tucked under the
  outline only as far as the middle of the ink, so a thin pen's fill no
  longer shows in steps outside it.
- **Dragging a colour off the bar is smooth.** The held colour follows the
  finger exactly instead of trailing behind it.
- **Boards land where you expect, and stay tidy**
  ([#43](https://github.com/Joost-8/FineNotes/discussions/43)). A new board
  or notebook is never made inside another notebook's own folder, wherever
  the folder came from: the open notebook, a right-click, or a folder picked
  in the New notebook or Import dialog. A board makes only its own folder;
  its Images, Exports and other folders appear when something is saved
  there, and until then the file list shows no arrow beside it.
- **Exporting a board** gives one page the size of the drawing, not a 1 m
  page with the drawing small in its middle. The AI reads the drawing the
  same way, so handwriting on a board is large enough to read.
- **Search and the contents on a board** go to the word or heading itself,
  across as well as down. The contents list no page numbers on a board.
- **Ask on a board** sends what is on screen with each question, instead of
  asking you to pick pages from a board that has one.
- **A board reopens where you left it**, at the zoom you left it at, as a
  notebook reopens on its page.
- **Fit on a board** is called Fit drawing (the zoom's button) and "Fit the
  whole drawing on screen" (the command palette), which is what it does.
- **Send pages to…** no longer lists boards, which take no pages.
- On a board, page-only things are gone: page numbers and the header,
  Scan document, Import PDF and Copy highlighted text. The New board dialog
  no longer offers Import from another app, which always makes a notebook.
- On a dark page, a sticky note's ink, text and paper are shown as the rest of the page is, so
  ink and text never change colour when they land on a note.
- A text box laid over a sticky note folds away with it and comes back when it opens; one dropped
  on an open note becomes its text.

## [2.7.0] - 2026-11-02

Page margins, cover tape, fills, path arrows, hearts, arcs and folded or
typed-on sticky notes store something older versions cannot show: a
notebook that uses margins or tape opens read-only in FineNotes 2.6 and
earlier, and the rest show as ordinary ink. Update FineNotes on every
device first.

### Added

- **Import Notability's new .ntb notes**
  ([#90](https://github.com/Joost-8/FineNotes/pull/90), thanks
  [@fariszyzy](https://github.com/fariszyzy)). A `.ntb` file, a zip of
  them, or an Auto-backup in the new format now imports like a `.note`:
  handwriting, highlights and shapes, typed text and text boxes, pictures,
  sticky notes, lined and graph paper, and PDF pages with the ink on the
  words it marked.
- **Get the font an imported note was typed in.** When a text box names a
  font this device lacks, the ⚠ beside it in the font menu becomes a
  download, and the import result offers it too. Open-licence fonts (Caveat,
  Patrick Hand, Lato and 20 more) come as themselves. Apple's fonts may not
  be passed on, so Notability's Chalkboard SE gets Comic Relief instead,
  sized to wrap where it did. Fonts go in `FineNotes assets/Fonts` with
  their licence, so one download reaches every device the vault syncs to.
- **Search the text of your PDFs**
  ([#112](https://github.com/Joost-8/FineNotes/discussions/112)). The
  notebook search finds words printed on a notebook's PDF pages, marked PDF
  in the list, and lights them on the page, whole words, as it lights
  handwriting. Scanned PDFs have no text to search.
- **Search a phrase.** Several words typed in order ("recipe for
  defining") are found as one: pages holding the phrase come first, and
  only the phrase lights, in PDFs, text boxes and handwriting, across a
  line break too. Pages with the words apart still follow.
- **Text boxes light the words found**, not the whole box.
- **Importing a ZIP keeps its folders.** Notebooks from a ZIP of a whole
  library (a Goodnotes export of several folders, a zipped backup folder)
  go into the same folders under the folder you import to, instead of all
  into one. A folder that only wraps everything else is left out, and a ZIP
  inside the ZIP becomes a folder of its own.
- **Scroll on past the last page to add one**, on a computer
  ([#111](https://github.com/Joost-8/FineNotes/issues/111)). At the end of a
  notebook, keep turning the mouse wheel or swiping the touchpad: the page
  stretches, the same ring as a finger's pull fills, and when you stop a new
  page is added. A scroll that only runs into the end, and Ctrl+wheel zoom,
  add nothing. As with the finger's pull, a single page never grows.
- **Export pages as pictures**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)). Export
  now offers PDF, PNG or JPG. One page becomes one picture; several go into
  a new folder, one picture per page, named after the notebook and the page
  number. Pictures are 2 pixels per page pixel (2048 × 2896 for A4), and
  PDF pages under the ink are drawn sharp at that size.
- **Export the pages you selected**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)). Select
  pages in the page overview and choose Export: the dialog shows just those
  pages and asks only for the format, not for the pages again.
- **Select a PDF's text by holding it**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)). Hold a
  finger on a word of a PDF page, with any tool, and the word is selected,
  as on the iPad: drag the handles at either end to take more or less, and
  Copy sits right above it. Paste, Text box and Comment are in its ⋯ menu.
  A right-click does the same on a computer, and so does the lasso's
  Pencil held still.
- **Every font on your device for text boxes**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)). The font
  menu has More fonts: the computer's own fonts, or on the iPad the ones
  it has built in, each shown in itself. A device without the font shows
  the box in the font it was picked over, and the menu marks it; so does
  FineNotes 2.6 and earlier. Text boxes imported from Goodnotes and
  Notability keep the font they were written in, too.
- **Arrows along a path**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)). Draw a
  path with turns or a curve, finish it with an arrowhead (or pull back a
  little way along the last stretch, as for a straight arrow) and hold: it
  snaps to clean straight runs with small rounded corners, the runs level
  and upright when nearly so, or to a smooth curve, with the head along its
  last stretch. Its heads and corners change like a line's. Only on a hold,
  so handwriting stays handwriting. FineNotes 2.6 and earlier show it as
  ordinary ink without its head.
- **Hearts.** Draw a heart, round or tall, and hold, or with Auto shape
  on, and it snaps to a clean heart; the Shape tool has one too, after the
  star.
- **Arcs, semicircles and pie slices.** Hold at the end of a curve and it
  snaps to a clean arc of a circle; a near half, quarter or three quarters
  comes out exact, its ends level when nearly so. A curve closed by two
  lines to its centre snaps to a slice, and a curve closed by a straight
  line across (a D) to a semicircle. Only on a hold, so a C or a D written
  with Auto shape on stays handwriting.
  FineNotes 2.6 and earlier show these three as ordinary ink.
- **Domes and right angles.** A curve closed by a straight line across,
  flatter than a half circle, snaps to a clean dome, its base level when
  nearly so. Two straight lines meeting at a right angle snap to an exact
  one, its legs level and upright when nearly so; a checkmark or a written
  L stays handwriting. FineNotes 2.6 and earlier show both as ordinary ink.
- **Fold a sticky note away, and type on it**
  ([#94](https://github.com/Joost-8/FineNotes/issues/94)). A selected
  note's bar has Fold note: the note shrinks to a small note icon at its
  corner, as Goodnotes collapses one, and the page under it shows again. A
  tap on the icon, with the Pencil, a finger or the mouse, opens it where it
  was. With the Text tool, a tap on a note types on the note itself: the
  text stays on the paper, turns with it, and moves, copies and deletes
  with it. FineNotes 2.6 and earlier show a folded note open, and its text
  as a text box over it.
- **Skip compressed providers.** With OpenRouter, a switch under AI → More keeps a model off providers that say they run a compressed (fp4) version, since those read handwriting less well. OpenRouter still picks among the rest as usual.
- **A chisel tip for the highlighter.** Tap the highlighter in hand for its
  menu and pick the flat tip: a level highlight is then a band of one even
  height with square ends, as a real chisel marker draws it. Each highlight
  keeps the tip it was drawn with, on every device and in exported PDFs.
- **Fill.** A Fill tool (paint bucket) fills the area inside an outline you
  drew, behind the ink: tap inside a circle, a box or any closed shape. It
  has its own colour, as the Shape tool does, so picking one leaves the
  pen's alone. Its pill picks the colour and how far a fill reaches
  past small gaps in a hand-drawn outline. An area that is not closed is
  left alone. Tap a filled area again to give it another colour. It waits
  in More tools until Customize toolbar puts it on the bar.
- **Scribble to fill.** A scribble inside a closed outline, over nothing to
  erase, fills that area. It has its own switch in the pen's Pen gestures,
  beside Scribble to erase.
- **Cover tape**, for studying, as Goodnotes' tape. Pick Cover tape in More
  tools (or put it on the bar) and drag across what to hide: an opaque strip
  of tape, in one of six colours and three heights, lies over it. The first
  two buttons in the tape's pill choose a straight strip or a freehand one
  that follows your drag along a smooth curve, however shaky the hand,
  the little hook where the pen lands cut off
  ([#160](https://github.com/Joost-8/FineNotes/discussions/160)); the
  choice is remembered. Tap a tape
  with a finger, or with the Pencil or mouse, to see what is under it; tap
  again to cover it. The eye in the tape's pill shows or covers every tape
  on the page, and a covered tape hides typed text under it too. Shown
  tapes are this view's only: a notebook always opens, syncs and goes to AI
  with its tapes on. Export as PDF has a tape button to leave every tape
  out, for an answer sheet. The lasso moves, turns,
  resizes, recolours and copies a tape like ink, and the eraser takes it off
  whole. A notebook with a tape opens read-only in FineNotes 2.6 and earlier.
- **Correct any handwritten word.** Lasso a word and choose Correct in the
  "…" menu, or hold a finger on it (right-click with a mouse) and tap
  Correct: the card an underlined word opens comes up for it, underlined or
  not, and the answer teaches Grape the same way. A page not read yet is
  read on this device first. Lasso a whole sentence and Correct opens it in
  one field: every word you change is learnt as a misread of its ink, and
  a word the reading split or joined is learnt as the whole line. Every
  correction counts when you teach Grape your handwriting again.
- **Copy style.** Copy style in a lasso selection's menu takes its ink's
  look: colour, width, pen or highlighter, and a shape's line, fill and
  corners. Tap or sweep the Pencil or mouse over other ink to give it the
  same look, one undo step a sweep, until you pick another tool or close
  the bar at the bottom. Fingers still scroll.
- **A Basic calculator.** The calculator's title bar switches between its
  scientific keys and a pocket calculator laid out as the iPhone's: one big
  number that shrinks to fit, big round keys, the operator you pressed lit,
  2 + 3 × 4 = 14, = again repeats the last step, C then AC. Insert puts the
  sum or its answer on the page, sums go into the notebook's history, and a
  keyboard types into it (Escape clears, then closes). It opens in the mode
  you left it in; Scientific until you switch.
- **Desk colour**
  ([#67](https://github.com/Joost-8/FineNotes/discussions/67)). The ⋯ menu
  of a notebook has a Desk row: the background around the pages is with
  the pages, light, dark, or a colour of your own. With the pages, dark
  pages lie on the same grey desk as light ones, so their edges show, and a
  page too close to it still gets a desk that sets it apart. Dark PDF pages
  is in the ⋯ menu too, while pages are dark; both left Settings.
- **Colours on dark pages look as they do on the page.** The pen's
  swatches, the pen button and the width preview show each colour as dark
  pages show the ink.
- **Export on plain paper**
  ([#67](https://github.com/Joost-8/FineNotes/discussions/67)). The grid
  button in Export as PDF leaves out the paper's lines, grid, dots and
  texture: ink, text, pictures and PDF pages stay, on the paper's colour.
  The choice is kept for the next export.
- **Margin.** ⋯ → Margin gives a page room to write beside its PDF or paper:
  on the left, the right or both, 10 to 60 % of the page wide, on plain,
  lined, grid or dotted paper, for this page, the PDF pages or all pages (PDF
  pages by default in a notebook of slides and handwritten pages). The PDF or
  paper keeps its size and place, and a margin on the left moves everything on
  the page with it, so ink stays on the words it was written over. The page
  changes as you choose and the slide stays on screen while the width is
  dragged; one undo takes it all back. The slider never makes a margin
  narrower than what is written in it; No margin asks first and deletes what
  lies wholly in it (one undo brings it back). It exports with the page to PDF
  and pictures; in a notebook with margins, a button in the export dialog
  steps through all margins, only those with ink, and none.
- **Hold an export button to see what it does.** A long press on any button
  in the export dialog shows its description, since a finger cannot hover.
  Built on Faris's pull request #92.
- **Draw with a finger**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)). ⋯ › Draw
  with finger lets one finger write while two pan, for when the Pencil is
  flat or away. The Pencil's first touch turns it off again.
- **Ask AI about a selection**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)). The lasso
  menu has Ask AI, which sends just the selection as a picture. A new chat
  now starts without the page, unless "Ask AI starts on the open page" is on.
- **Whisper large-v3-turbo**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)), on the
  desktop: the most accurate on-device transcription, kept outside the vault
  so sync never carries its 574 MB. Every speech model is checked when it
  loads and downloaded again if a sync replaced it.
- **The transcript in the Recordings card**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)). A
  recording's card in the sidebar shows its transcript; tap a time to play
  from there.
- **Import PDF in the New notebook dialog.** A button at the end of the
  Paper row makes a notebook of a PDF's pages, from your files or the vault.
- **Cover tape side handles.** A selected tape has a handle on each end and
  each long edge: drag one to make the tape longer or taller.
- **Arrows on the pen and colour rows, for a mouse.** Where a row hides
  more, an arrow at its faded end slides it on; the wheel scrolls it too.
- **Links for the iPad's Shortcuts.** `obsidian://finenotes?do=new` opens
  New notebook (`&last` makes one with your last choices), and
  `?do=pdf&file=…` makes a notebook from a PDF in the vault and opens it.
- **The FineNotes inbox.** A PDF saved into the hidden FineNotes inbox
  folder (from Shortcuts, Files or a file manager) becomes a notebook by
  itself, in your new-notebook folder.
- **Drop a PDF on a notebook** to add all its pages after the last one.
  Dragging from Obsidian's file list works on the iPad too: the drop no
  longer lands on the file drawer's backdrop.
- **Laser pointer options**
  ([#89](https://github.com/Joost-8/FineNotes/pull/89), thanks
  [@volychev](https://github.com/volychev)). Pick its default colour, which
  its button shows, and how many dots its trail drops (0 for a smooth beam)
  under Settings › Writing › More.
- **No cursor over the page**, on a computer: Cursor › None.

### Changed

- **Joined pages live in the notebook's settings only.** The New notebook
  dialog no longer asks: join the pages of any notebook, new or old, from
  its gear under Pages, and set them apart there again. Set apart, each
  page keeps its own part of what ran over the join.
- **Zoom box auto-advance is switched in the Zoom box only.** Its row in
  Settings → Writing is gone; the double-arrow button on the Zoom box's bar
  turns it on and off as before, and keeps the setting you had. The
  threshold row's ⓘ says where the button is.
- **Flicking again while the page coasts speeds it up**
  ([#110](https://github.com/Joost-8/FineNotes/issues/110)). A quick flick
  the same way, with a finger, the pen and the Hand tool, or Space held,
  adds the coasting speed to its own, as on an iPhone, so a long notebook
  goes by in a few flicks. Before, every flick started again from rest.
- **Settings sit where they are used.** Highlighter opacity and Straighten
  lines are in the highlighter's own settings (pen menu, highlighter in
  hand); the Zoom box's line spacing and auto-advance zone behind a gear on
  its bar.
- **Read with: Off, Grape or Mine.** Reading handwriting on this device
  and reading with your own model are one choice now, in the AI menu and in
  Settings › AI and handwriting, whose reading rows need no key.
- **Each AI service keeps its own model** when you switch between them.
- **Lasso Screenshot includes the page under the selection**, PDF too
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)); one switch
  takes ink only, as before.
- **Learn your handwriting in one window**, and sliders drag at once.
- **New notebook in the file explorer is on by default** for new installs.

### Fixed

- **Dragging a slider no longer opens Obsidian's sidebars**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)). A finger
  drag on a size slider, or anywhere on the tool bars and the recording
  player, was taken as a swipe.
- **Sticker previews fit their boxes**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)).
- **Stroke stabilisation works on the iPad**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)). It reaches
  twice as far, so a Pencil's longer wobbles are steadied too.
- **The highlighter finds the text of large PDFs**
  ([#107](https://github.com/Joost-8/FineNotes/discussions/107)). A PDF whose
  text failed to load once is read again a little later, instead of never
  until the notebook reopens.
- **Tap a sticky note again to type on it.** A tap selected a note with
  text, and every tap after that only kept it selected, so its text could
  only be reached with the Text tool. Now a second tap on a selected note
  types in its text (or starts it), with the lasso, the Pencil, a finger or
  a mouse, as a second tap on a text box does. A finger tap on a note's text
  selects the note, as a lasso tap does, instead of picking up the text on
  its own.
- **PDFs stay as they are when you pick another page appearance**
  ([#67](https://github.com/Joost-8/FineNotes/discussions/67)). Page
  appearance and the PDF choice were one list, so picking Match Obsidian
  after "Dark, PDFs as they are" turned PDFs dark again. They are two
  choices now, Page appearance in Settings and Dark PDF pages in the ⋯
  menu, and neither changes the other.
- **Goodnotes notebooks import whole.** Most handwriting in Goodnotes 6
  notebooks was written in a layout the import could not read, so pages came
  over nearly empty; every stroke now comes over, at its width, with
  highlighters as highlighters. Typed text from older Goodnotes text boxes,
  turned pictures, a page given another paper or moved in Goodnotes, and
  handwriting saved in a sheet's PDF as annotations come over too, the last
  as strokes you can edit. A JPEG 2000 picture, which Obsidian cannot show,
  is named as one in the import's report.
- **A notebook copied into the vault finds its files.** A notebook brought
  in from outside Obsidian, with its PDFs and pictures beside it, finds them
  relative to itself when it opens, wherever its folder now is, and saves
  the corrected paths. Names with accents (ü, é) are saved in one spelling,
  so they are found on every system.

## [2.6.0] - 2026-10-30

Linked shapes and Pencil tilt store something older versions cannot draw:
a notebook that uses either opens read-only in FineNotes 2.5 and earlier.
Update FineNotes on every device first.

### Added

- **Drag a lasso selection onto another page.** A selection dragged over
  another page and let go lands there, as one undo step; held near the top
  or bottom of the view, the notebook scrolls under it. Ink, pictures, text
  boxes, tables and graphs go together, with their links, checklist tasks
  and audio times. With the pages joined it may lie over the join, as ink
  can, and belongs to the page under the pen.
- **Lines snap level or upright**
  ([#51](https://github.com/Joost-8/FineNotes/discussions/51)). A line or
  arrow drawn with its ends within a few pixels of level or upright on
  screen (and at most 4° off) comes out exactly level or upright: a held
  line, an arrow, the Shape tool's line and arrow, and the highlighter's
  straight line. A long line drawn at a slope keeps it, at any zoom.
- **Move a shape's corners and ends**
  ([#51](https://github.com/Joost-8/FineNotes/discussions/51)). Select one
  shape on its own and tap the corner points button in its bar: a ring
  sits on each of its corners or ends, and dragging one moves that point
  alone, as in Goodnotes. A rectangle with a corner moved becomes a
  four-sided shape; an arrow's head turns with its shaft. Circles, ellipses,
  rounded rectangles and clouds have no corner points.
- **Shapes snap to each other**
  ([#51](https://github.com/Joost-8/FineNotes/discussions/51)). While you
  draw a line, an arrow or a rectangle with the Shape tool, or hold a shape
  you drew, its ends and corners snap to the corners, ends and midpoints of
  the shapes already on the page, and a small ring shows where.
- **Lasso takes what it touches** (discussion
  [#51](https://github.com/Joost-8/FineNotes/discussions/51)). The lasso
  now takes a stroke or shape when any part of it is inside the loop, as
  Notability does; Settings › Writing › More brings back Goodnotes' rule
  (at least half of it). While you draw it, the lasso shows only its line.
  Turn into › Text, Task, Link to… and Contents heading read every word the
  lasso touched, whole.
- **Tap a shape with a finger to select it.** With the pen (or another
  drawing tool) in hand, a finger tap on a shape, an arrow or a table
  picks the lasso and selects it with its handles and bar, as a tap on a
  picture does.
- **Screenshot from the lasso.** The lasso's menu has Screenshot for any
  selection: a small window shows what is selected, as drawn on its page's
  paper, with Copy (to the clipboard, to paste into another app or note)
  and Share… (the system's share sheet). Where the device cannot share a
  picture, Save image puts it in the notebook's pictures folder instead.
- **The lasso's menu fits what you selected.** One kind of thing keeps its
  own options (a shape its fill and line, a table Edit table), and
  handwriting counts as one kind however many strokes it is. A mix of
  kinds gets only its ink's colour, and Turn into offers only what fits: a
  shape is not offered Text, Contents heading or Task.
- **Turn a selection with two fingers.** Two fingers on a selection or a
  selected picture, or either side of a small one, turn it about its
  middle, drawn toward the page's 45° steps as the knob is; the lift is one
  undo step. Two fingers elsewhere still zoom the page.
- **Linked shapes**
  ([#51](https://github.com/Joost-8/FineNotes/discussions/51)). Select one
  shape on its own and a dot sits beside each of its sides, as in Goodnotes:
  drag one out, or tap it, for a copy of the shape joined to it by an arrow
  with right-angled bends; drop the arrow on another shape instead and it
  joins the two at the side nearest where you let go, with no copy. Arrows
  are drawn thin, one width for all. The arrow stays joined when either
  shape moves.
  Right after, a bar beside the new shape turns it into a rectangle, circle,
  triangle, diamond or rounded rectangle. Notebooks with linked shapes open
  read-only in older versions of FineNotes, so update FineNotes on every
  device first.
- **Paste a transcript onto the page.** A transcribed recording in the
  sidebar's Recordings list has a paste button beside Transcript: it puts
  the transcript's text, as you left it in its note and without the
  times, onto the page in view as a text box, under what is drawn there.
  Undo takes it off again.
- **Stylus-only mode, the Hand and the Magnifier.** Stylus-only mode makes
  the page listen to the stylus alone: a palm, a finger or a mouse resting on
  the glass moves neither the ink nor the page, and a finger's scroll, pinch
  and taps are off. Its toolbar button, Stylus only, switches the mode on and
  off, and the command "Turn Stylus-only mode on or off" can take a hardware
  key. The Hand tool moves the page (with its fling) and the Magnifier zooms
  it: drag up or down, tap to zoom in a step, or use the pill's zoom out, fit
  page and zoom in. All three wait in the toolbar's More tools menu at first.
- **Hide pen options while writing.** A new choice in the pen menu's Pen
  settings and under Settings › Writing › More: the pen's options (pen
  type, widths and colors) tuck away as soon as the pen or highlighter
  starts writing, wherever they sit, as a second tap on the pen does.
  "Until you tap the pen" keeps them away until you tap it; "Until the pen
  lifts" brings them back by themselves once the pen has been off the page
  for a second. Never by default; the eraser, lasso and other tools keep
  their options.
- **Click the pen's side button for the pen menu.** With the pen held just
  above the page, a click of its side button opens the pen menu, as on a
  Samsung tablet, and the next click closes it. Holding the button while
  you write still erases, lassos or moves the page, as set. A new setting
  in Settings → Pens and shortcuts, **Side button click**, turns the click
  off. Not on iPad: the Apple Pencil has no side button.
- **Grey out while erasing**
  ([#51](https://github.com/Joost-8/FineNotes/discussions/51)). A new
  switch in the eraser's mode list: Whole stroke and By line draw what they
  take grey until the pen lifts, as Notability does, instead of hiding it
  at once. Off by default.
- **The toolbar at any edge**
  ([#50](https://github.com/Joost-8/FineNotes/issues/50)). The Toolbar row
  in a notebook's ⋯ panel puts it along the top (as before) or the bottom,
  or upright at the left or right. The page makes room on that side, up to
  the tab's header, and keeps the spot you were reading. Upright, every tool
  stays on the bar: its buttons shrink to fit, and past their smallest the
  bar scrolls. Its menus open toward the page from every edge, a tool's bar
  resting by the toolbar goes with it, and each device keeps its own place,
  so an iPad and a laptop can differ.
- **Joined pages**
  ([#51](https://github.com/Joost-8/FineNotes/discussions/51)). A notebook
  can join its pages: no gap between them, down or across, and everything
  runs on over the join, as on one sheet. Pen, highlighter, shapes, the
  eraser, the lasso, pictures, sticky notes, text boxes and tables all
  work across it. Choose **Joined pages** in the New notebook dialog, or
  switch it in the notebook's settings under Pages. Each page still stores
  and exports its own part, so the pages stay pages in the page list, in a
  PDF and on every other device. A small mark beside the page shows where
  one page ends. Off by default.

- **Your own shortcuts, per device**
  ([#69](https://github.com/Joost-8/FineNotes/pull/69),
  [#79](https://github.com/Joost-8/FineNotes/pull/79)). Settings → Shortcuts
  lists every tool and command with its key. Tap a key to record a new one:
  a keyboard key, a right click, a pen's side button or eraser end, or a
  mouse's middle, back or forward button. A tool can switch on a press or be
  held, back to the tool before when you let go. Each device keeps its own,
  and two actions on one key do nothing until one is changed. A side button
  recorded here wins over the side button settings. Thanks to
  [@volychev](https://github.com/volychev).
- **The Magnifier's Zoom box**
  ([#70](https://github.com/Joost-8/FineNotes/pull/70),
  [#86](https://github.com/Joost-8/FineNotes/pull/86)). Write large in a
  window while the ink lands small on the page, as in Goodnotes. In Zoom box
  mode one tap on the Magnifier opens the box on the page you are reading,
  with the pen still in hand. Drag the frame on the page to move it and its
  handles to resize it; pinch in the window to magnify. ↵ and auto-advance
  move the box on, from page to page too. Writing in it is as smooth as on
  the page, palm rejection included, and in Stylus-only mode a finger in the
  window moves nothing.
  Thanks to [@volychev](https://github.com/volychev).
- **Choose when shapes snap**
  ([#84](https://github.com/Joost-8/FineNotes/pull/84)). Make shapes, in
  the pen menu, has three choices: when you hold the pen still (as before),
  when you lift it too, or off. A slider sets how curved a stroke may be and
  still become a line or shape, and the pill's Auto shape button switches
  snapping on lift. Brackets and integral signs written quickly are no
  longer straightened into lines. Thanks to
  [@volychev](https://github.com/volychev).
- **Pencil tilt** (discussion #51). Settings › Advanced › Pencil tilt: hold
  the Pencil flat and the Brush pen paints a wider stroke, up to three times
  its width, for shading. Held as you write, nothing changes. Only shaded
  strokes keep the tilt, so other notes stay as they were; an older FineNotes
  opens a notebook with shaded strokes read-only. The input debug overlay
  shows what the pen reports.

### Fixed

- **Sharp PDF pages at every zoom**
  ([#80](https://github.com/Joost-8/FineNotes/issues/80)). Small text and
  pictures in a PDF looked soft on an iPad, most between about 1.4× and
  2.5× zoom on an A4 page, and a little even at the zoom a notebook opens
  at. A PDF page is now drawn at exactly the resolution of the screen, and
  zoomed in past what one picture of the whole page can hold, the part on
  screen is drawn sharp on top of it, from whatever zoom that happens at
  rather than from 2.5×. Those sharp parts come in larger pieces, so a
  screenful takes about a third of the time it did.
- **No blank pages on a fast scroll through a PDF**
  ([#80](https://github.com/Joost-8/FineNotes/issues/80)). Pages came on
  screen as plain paper, with only the ink on them, until the PDF was drawn
  half a second or more later. The pages a scroll shows next are now drawn
  before they arrive, in the order they come, and the pages on screen are
  drawn before any sharper detail.
- **Smoother over a PDF.** Moving about a zoomed-in PDF page drew the same
  parts of the PDF again and again (half of all it drew, in one test), and
  every frame of a scroll or a page turn changed two screen-sized pictures
  where one now does, so page turns stutter less.
- **The eraser keeps up with the pen.** Each move of the eraser drew the
  whole screen again, and every tile under any stroke it touched from
  scratch, the PDF and every highlight on it included; a long stroke or a
  scribbled highlight made each move slower than the pen. Now only what
  the eraser changed is painted again, once a frame. Measured with the
  CPU slowed four times: an eraser pass over a page of 845 strokes took a
  fifth of the time it did, and over thirty stacked highlights a quarter,
  with a few stutters where there were dozens.
- **No freeze when a zoom comes to rest, or a PDF page arrives.** Every
  tile on screen was drawn again in one frame, half a second with stacked
  highlights on a slow CPU. They are now drawn a few a frame, the last
  zoom's tiles standing in meanwhile, and a PDF page or its sharper detail
  arriving paints the ink over it again the same way.
- **Panning moves the page instead of painting it again** (iPad and
  Android). The picture of the pages now reaches a little past the screen
  on every side, and a scroll or pan it still covers moves it as it is;
  it is painted again only once the view passes its edge. Every frame of a
  pan used to paint and hand over a screen-sized picture.
- The debug overlay says what the highlighter did where it came down on a
  PDF page: which text it snapped to, or why it drew freehand (the page's
  text not read yet, no text on the page, or the pen beside the text).
- On an iPad short of memory, a PDF page no longer shows as a missing
  source when the iPad runs out of room for it: FineNotes frees what is
  not on screen, keeps fewer pages around from then on, and draws the page
  again. Older iPads (iPadOS 15 and earlier) and Android tablets with 2 GB
  or less keep fewer from the start. The debug overlay shows how much PDF
  memory is in use.
- Highlighter strokes had darker dots along them on the iPad
  ([#85](https://github.com/Joost-8/FineNotes/issues/85)). The iPad drew
  a wide translucent line darker in places along it; a highlight is now
  laid down in one even coat, old highlights included. iPadOS also
  sometimes hands over the same pen positions twice, and those repeats are
  now dropped as they arrive.
- The notebook could scroll by a few pixels in Obsidian when a tool's bar
  along the bottom was tucked away, which narrowed the page by a scrollbar's
  width and changed its zoom a little.

### Changed

- **A button you hide leaves nothing on.** Turned off in Customize toolbar,
  an item's effect ends: Stylus only goes off, the ruler away, a recording
  stops and is saved, a sticky note waiting to be placed is dropped, and a
  hidden tool in hand gives way to the pen. While it is off, its shortcut or
  command does nothing, so nothing can be on with no button to show it. An
  item in the More tools menu keeps working.
- **The freehand lasso works as Goodnotes' does.** Its line is Goodnotes'
  blue and stays open while you draw; on the lift it closes with a straight
  line and stays round what it took, with no rotate knob until you ask for
  the resize handles (two fingers still turn it). Drawn round nothing, the
  loop stays a moment with a camera button that takes a screenshot of that
  patch of page, PDF included.
- **The page uses the whole view.** Obsidian's padding around the notebook
  (a frame round the toolbar and a band at the foot) is gone, so the page is
  larger. The page counter, the zoom readout and a toolbar along the bottom
  keep clear of the iPad's home indicator and of Obsidian's status bar.
- **New board, named.** The New notebook dialog's ∞ now says "New board".
- **Resize handles on request**
  ([#51](https://github.com/Joost-8/FineNotes/discussions/51)). A lasso
  selection of handwriting, text or several things no longer shows its
  corner handles at once: the corners button in its bar shows them (and
  hides them again). One shape on its own still shows them straight away.
  The bar is now Cut · Copy · Duplicate · Delete · corners · ⋯.
- **Six colours and larger pens in the pen's bar.** The colour row shows six
  colours at a time; the rest, and the +, are a swipe away. The pen types
  are a little larger, each its own button with a border, the pen in hand
  ringed in the accent colour.
- **Hide toolbar tools.** Customize toolbar, at the end of the More tools
  menu, now has three places for every tool: on the bar (drag to reorder,
  the top is leftmost), in the More tools menu, or hidden. A tool in the
  menu hides with its crossed eye, and (+) brings it back.
- **Pen settings in the pen menu.** The pen menu's Pen settings page now
  also holds "Hide pen options while writing" and "Back to the pen", with
  all four choices, and its Pen gestures page holds "Hold to make shapes".
  "Hold to make shapes" and "Back to the pen" are no longer in Settings ›
  Writing; what you had chosen is kept.
- **The pen types as a row, as in Goodnotes.** Every pen type, the
  highlighter included, now sits at the start of the pen's bar, each drawn
  in its own ink: tap one to write with it. Hold a pen and drag it to put
  the row in your order; none can be added or taken away. Four show at a
  time and the fifth is a swipe away; upright at a side the row runs down
  the bar. The ⌄ after the pens (or a tap on the pen in hand) keeps the
  laser pointer, Pen settings and Pen gestures; the Pen type list it used to
  open is gone.
- **Turning a selection or a picture settles**
  ([#51](https://github.com/Joost-8/FineNotes/discussions/51)). The rotate
  knob no longer follows every tremor of the pen: a tap or a wobble turns
  nothing. The knob, and now two fingers, draw the turn gently toward every
  45° of the page (0°, 45°, 90° …), whatever angle the item started at: it
  slows near a step and goes on through it, never stopping, and let go
  close to one it lands there exactly, so a shape drawn slightly crooked
  ends level, never at 89°. A small readout shows the angle on the page
  while you turn.
- **Size marks at true size**
  ([#76](https://github.com/Joost-8/FineNotes/pull/76)). The pen widths and
  eraser sizes in the pill and their menus are drawn as large as the ink or
  the eraser is on the page at the zoom you are at. Zoomed in past what a
  button can hold, a control's marks shrink together, so the sizes keep
  their ratios and stay apart. Before, the larger ones were all cut to the
  same size.
- **Update reminders.** While a newer FineNotes is out, "Update available"
  comes back under the toolbar's gear every other day until you update, and
  tapping it opens FineNotes' page in Community plugins, where Obsidian's
  Update button is. The gear's Notebook settings show the new version with
  an Update button and "Don't show again". Settings › Advanced › Updates
  chooses between Remind me (the default), a dot on the gear only, or no
  checking at all.
- **FineNotes' own folders.** Templates and stickers now live in one folder,
  `FineNotes assets` (as `Templates` and `Stickers`); a vault still using
  the old default folders has them moved there on the next start, and a
  folder you chose yourself stays where it is. New handwriting practice
  sheets go into `FineNotes assets/Handwriting sheets`, and so do your
  corrected words, which were kept in the plugin's own folder, where
  reinstalling FineNotes deleted them.
- **Learning your handwriting again.** After every 50 corrected words, a
  notice offers to learn again. Learning again keeps the new model only if
  it reads your test lines better than the one you have, not just better
  than Grape, so it never makes reading worse. Practice sheets now say to
  keep them: each time FineNotes learns, it learns from every sheet in the
  vault.
- **The tap that closes a popover only closes it.** A pen or mouse press on
  the page while a tool bar menu is open closes the menu and writes
  nothing; the next press writes. A finger still scrolls.

## [2.5.0] - 2026-10-25

### Added

- **Endless boards** ([#46](https://github.com/Joost-8/FineNotes/issues/46)).
  The infinity button in the New notebook dialog makes a board instead of a
  notebook: one page that grows as you write near its edges, on blank,
  dotted or squared white paper. It opens at writing size on the middle of
  your drawing, scrolls freely in every direction, and zooms out until the
  whole drawing fits. A board has no page list, page counter or PDF pages.
  Exporting it, Ask AI, handwriting reading and search still treat it as a
  page and come in a later version. A FineNotes that knows no boards opens
  one as a single page.
- **A ruler to draw along**: a straight ruler, a set square or a protractor.
  The ruler button lays it over the page, level in the middle. One finger
  or the mouse slides it, two fingers turn it with snapping (off, 5°, 15°
  or 45°), and its centimetres are the page's at the zoom you are at. A pen
  or highlighter line started near its edge follows it and is stored
  perfectly straight. The chevron on the button picks the kind and the
  snapping.
- **Sticky notes you write on**, in ten colours. Pick a colour on the
  sticky notes button and tap the page where the note should go. Ink that
  starts on a note belongs to it: it moves, resizes, turns, copies and
  deletes with the note, and the eraser and lasso reach it. Notebooks with
  sticky notes open read-only in older versions of FineNotes, so update
  FineNotes on every device first.
- **Customize the toolbar.** A new toolbox button at the end of the tools
  opens the tools the bar does not show (stickers, sticky notes, the ruler
  and Record audio at first), and Customize toolbar: one list of the bar's
  tools from left to right, where you drag a tool to move it, tap (−) to
  take it off the bar and (+) to put it back. The pen always stays.
  Stickers and sticky notes are tools of their own now, no longer in the
  Insert image menu.
- **Move the tool bar to any side, as in Goodnotes.** Hold the pen,
  eraser, text or shapes bar for a moment and drag it: it shrinks to a
  square showing the tool, and when you let go it springs to the nearest
  place: under the toolbar, along the bottom, or upright along the left or
  right edge. Upright, the pen's bar shows one width button and three
  colours, with the rest behind a ⌄. Its menus open toward the page, and
  the page counter, zoom readout, recording pill and audio player step
  aside for it. Every tool's bar goes there, and each device remembers its
  own place.
- **A pen colour row that grows, as in Goodnotes.** A colour added with
  the pen's + now joins the end of the row and stays there, instead of
  pushing one out; the + moves along after it. The row shows as many
  colours as the bar has room for, up to ten, and you swipe along it for
  the rest (up to 24 for each pen type). To take a colour out, tap it and
  choose Delete in the picker, or hold it and drag it off the bar.
- **Design your own paper.** "Design a paper…" under My templates' + opens
  a designer with a live preview: size (now up to A0) and orientation,
  paper colour, a paper grain, lines, squares or dots in mm and their
  colour, margins, a blank area and margin lines. Saved papers list in My
  templates and work for new pages and new notebooks.
- **Turn handwriting into text** ([#42](https://github.com/Joost-8/FineNotes/issues/42)).
  Lasso some writing and choose Turn into › Text: FineNotes fills in what
  it reads there, a line for each written line, for you to check, and
  Replace swaps the ink for a text box in the ink's colour and size. Undo
  brings the ink back. On a computer, the command "Turn selection into
  text" does the same; give it a hotkey under Settings → Hotkeys. On the
  iPad, confirm with Replace: the keyboard's ✓ does not replace yet.
- **Lasso "One item".** A fourth lasso type: the pen picks up whatever it
  lands on and moves it in the same stroke, with no loop to draw.
- **Tables you can style and shape.** A cell can be bold and have its own
  text colour. Drag any column's or row's border to resize it. The lasso
  picks a table up, and Edit table on its bar starts typing in it. A table
  keeps to its page: it never grows past the page's edge, and typing near
  the bottom lifts it as far as needed.
- **New pages repeat your template**
  ([#39](https://github.com/Joost-8/FineNotes/discussions/39)). In a
  notebook made from a page in My templates, a new page repeats the
  template page it follows, and New notebook starts on the template you
  used last.
- **Double-tap with one finger to fill the screen with the page**, edge to
  edge with nothing around it, and again to see the whole page.
- **Full screen on a tablet.** The new button left of Add page (or its
  row in ⋯ when the toolbar is short of room) hides Obsidian's tab bar
  and title bar above a notebook, so the page gets about 90 px more height.
  The same button brings them back. Switch to a note in another tab and
  Obsidian's bars come back for it. The choice is kept on each device.
- **A dot when a newer FineNotes is out.** Once a day FineNotes reads the
  version of its newest release on GitHub and puts a dot on the toolbar's
  gear, with "Update available" under it until you close it with its ✕
  (once per version). A tap on it, or the line at the top of FineNotes'
  settings, opens FineNotes in Community plugins. It only tells you;
  Obsidian still does the updating. Switch it off under Advanced → Check
  for updates.
- **Calculation notes (for handwriting models that read maths).** Write a
  sum ending in "=" and the answer is offered beside it; a tap writes it
  after the "=", in your own hand if you have written the new symbol
  practice sheet under Learn my handwriting. Off by default, and only
  offered with a model that reads maths: Grape 2.0 does not yet.
- **A way to support FineNotes.** A heart at the end of FineNotes'
  settings, and Obsidian's support button on FineNotes' page in Community
  plugins, open FineNotes' GitHub Sponsors page.

### Changed

- **The eraser's size is the paper's**, like a pen's width: it erases the
  same patch of page at every zoom, and its size marks show it at that
  zoom. The size previews (eraser and pen) draw on the page's own paper
  and lines at the zoom, so a size reads against the lines it will meet.
- **Width marks at their real size.** The pen's width buttons and the
  eraser's sizes are drawn as thick as the line they write, or as large as
  the eraser is, on the page at the zoom you are at.
- **Widths in mm are the ink's.** The highlighter, brush and calligraphy pen
  draw wider than the width you pick (4×, 1.8× and 2.6×), but the width
  field, its presets, saved pens and the default width showed the number
  before that. They now show and take the width of the ink on the page: a
  highlighter that draws a 4.1 mm band reads 4.1 mm, and typing 4 mm gives
  a 4 mm band. Your pens and your ink are unchanged.
- **A clearer card for an underlined word.** What FineNotes read is now
  the card's large heading, so you see at once what to check. The other
  words your ink may say follow right under it without the "Did you mean"
  caption, which read like a spelling check. The rows say what they do:
  "Type what it says…", "It says “…”" (your spelling, kept) and "Add to
  dictionary".

### Fixed

- **Japanese, Chinese and Korean text in PDFs shows again**
  ([#49](https://github.com/Joost-8/FineNotes/issues/49)). Pages whose
  fonts were not embedded in the PDF drew no text, and their text could
  not be read or highlighted.
- **"Transcribe on this device" downloads its speech model again**
  ([#48](https://github.com/Joost-8/FineNotes/issues/48)). 2.4.x looked for
  the models in a place that had not been published, so every download
  failed.
- **Grey and dark paper keep their edges.** A page the colour of the grey
  background around it (Dark Paper, or a grey paper from the paper
  designer) now gets a background in another shade, so you can see where
  the page ends.
- **Right-click an underlined word to correct it, on a computer**
  ([#41](https://github.com/Joost-8/FineNotes/issues/41)). With a mouse
  there was no way to open the card of a word the handwriting check
  underlined: the mouse writes, and a right-click always opened the menu.
  A right-click on an underlined word, or on linked ink, now does what a
  finger tap there does; anywhere else it still opens the menu.
- **On Android, dialogs opened from the lasso menu stay open**
  ([#38](https://github.com/Joost-8/FineNotes/issues/38)). Add to contents
  or Link to… sometimes flashed up and closed at once.
- **The iPad keyboard's ✓ confirms a dialog's one-line field**, even
  while its text is selected, instead of typing a line break over it.
- **Erasing by line no longer takes a whole highlight.** A highlight
  (straightened or not), a shape, or a stroke running over several lines
  used to go whole as soon as the eraser touched its line. Now only its
  part on the stretch of line you erase goes: erase a word, and the
  highlight under it goes with it, while the rest of the highlight stays.
- **The page panel's Add button for contents** hides when there is nothing
  to add.

## [2.4.1] - 2026-10-22

### Added

- **Move or copy pages to another notebook** (FineNotes#33). In the page
  sidebar, tick pages and choose Move, then "To another notebook…": pick a
  notebook (the one you used last comes first, and a search finds the rest)
  or start a new one, and choose Move or Copy. The pages arrive at the end of
  the other notebook, which can be closed or open; a notice offers Undo, which
  takes them back out of both.
- **Select pages in the sidebar itself**, not only in the page overview:
  Ctrl/Cmd-click or Shift-click a page, or choose Select pages in its menu.
  Dragging one ticked page takes every ticked page with it.
- **Checklists that Obsidian's Tasks plugin finds.** A text box can be a
  checklist (the new button next to Bullets and Numbering), and a tap on a
  box ticks it. Handwriting becomes a task too: lasso it, then Turn into ›
  Task. The words are read on the device and you can correct them; a box
  appears beside the ink, and a tap ticks it. Every item is also listed in
  the note as a `- [ ]` task with a link to its page, so Tasks queries and
  Obsidian's own search show it. Tick it there and the notebook is ticked
  too.
- **Search shows what it found on the page.** Opening a search result now
  glides to the first match and lights up the handwritten words and text
  boxes that hold it, until you touch the page. A result of Obsidian's own
  search opens the notebook on the right page with the words lit, instead
  of the last page you read.
- **Ink replay.** While a recording plays, ink you had not written yet at
  that moment is pale and turns to full colour as the recording reaches it,
  as in Notability. Seeking shows that moment at once, and the page being
  written comes into view unless you are using the page. The pen button on
  the player bar turns it off.
- **The calculator solves and shows its working**, as Symbolab does. Type an
  equation in solve( ) and press =: every x, exactly (x = (5 − √13)/2), by
  moving terms, factoring or the quadratic formula; trig equations give every
  solution with k, and what has no exact answer is found in numbers (≈).
  ∫( ) without limits gives the antiderivative + C (substitution, by parts,
  partial fractions and more), and d/dx( ) the derivative. The new list
  button shows the steps, each named (Product rule, Substitute u = x²);
  Insert steps puts them on the page as a text box. ∫ with limits and the
  slope at a point have keys of their own in the Calculus tab.
- **Add and change saved pens in Settings.** Each saved pen now shows its
  stroke, in its ink and at its width, instead of a name and a number. A
  plus button next to Saved pens makes a new one (type, width, colour, with
  a preview); a tap on a saved pen opens it to change.

### Changed

- **A shorter lasso menu.** Cut, Copy, Duplicate and Paste sit across the
  top. Fill, line, corners, arrowheads and flip are one row each instead of
  eleven, and stay open while you try them. Contents heading, Link, Sticker,
  Comment and the new Task are under Turn into ›. A picture's menu gets the
  same tiles, with Arrange, Flip and Opacity as one row each.
- **One settings section for the models on this device.** "Handwriting",
  "Recordings" and "Models" are now **Models on this device**: the voice
  model (Whisper), Grape (handwriting recognizer model) and your learned
  handwriting model, each saying what it is for, whether it is downloaded and
  how big it is, with its choices under it.
- **Learning your handwriting in two steps**: write the practice sheets, then
  learn. The settings list your sheets, how many lines each has, and which
  ones your learned model was built from, and say how much better it reads
  than Grape alone.
- **The graph is laid out as GeoGebra's**: the plot on top and the list
  under it, or the list beside it in a wide window. A tap on a curve selects
  it: it is drawn heavier and only it shows its roots and peaks. A held point
  is pinned as A, B, … with a row of its own; sliders fold their range away
  behind their name; the grid has faint minor lines.
- **solve next to 6** on the calculator's number pad, in place of mod
  (mod is still in the Basic tab).
- **A much smaller download.** `main.js` is 2.3 MB instead of 9.7 MB, so it
  syncs on Obsidian Sync's Standard plan again: the handwriting model is no
  longer built into it. 2.4.0 already saved it next to the plugin; if you
  update from an older version, it is downloaded once when first needed.

### Fixed

- **A learned handwriting model is no longer deleted by "Use Grape".** It is
  now **Read with my learned model**, a switch that keeps the file. The model
  before your last learning is kept, to go back to, and deleting your learned
  model is its own button, which asks first.
- **Search lights the words the handwriting reader got wrong.** A word the
  transcript has right but Grape read otherwise ("Soft ware", "PIVJ" for
  "plus") is now found through the transcript and lit where it is written,
  and a word's neighbours no longer light up with it.
- **The calculator shows a worked answer whole.** A stacked answer (x⁴ over
  12 + C) was cut off at the bottom, and an integral's limits at the top;
  both now fit the display.

## [2.4.0] - 2026-10-21

### Added

- **Zoomed in on a notebook whose pages run across, turn the page by pulling
  past its edge**, as in Goodnotes (FineNotes#34). Zoomed in, the view keeps
  to the page you are on; a pull past its edge shows the next page, and a
  longer one glides there at the same zoom. While you pinch, the pages beside
  it show, and letting go settles on the page in the middle.
- **The calculator is a window** that floats over the notebook like the graph
  window: move it by its title bar, resize it from its corner (the keys grow
  with it), close it with its cross or the toolbar button. It stays open while
  you write and opens where you left it. Typed keys go to it only while it is
  the window in use.
- **The eraser button shows the eraser mode** in use: its own icon for Whole
  stroke and By line, also in the mode menu.
- **Pull past the last page to add one, zoomed in too**, with a placeholder of
  the coming page sliding in, as in Goodnotes. It now takes a deliberate pull,
  and a pinch never adds a page.

- **Grape 2.0**, a new handwriting model, replaces Grape 1.0 and the model
  choice in Settings: it reads faster, is smaller (5.7 MB) and reads small
  note writing and short maths better (on the developer's own notes, 13.4%
  of characters wrong against 21.2%). Learn my handwriting starts from it, so
  what was learned from Grape 1.0 is not used any more; practice again to
  teach it your writing.
- **Handwriting practice now includes maths**: each of the three sets has ten
  lines such as fractions, powers, roots, sums and integrals written in plain
  characters, so Learn my handwriting also learns how you write them. Sets are
  now 30 lines.

- **Stroke stabilization, per pen**, as in Goodnotes: a 0-100% slider in the
  pen menu, under "Pen settings" (tap the pen in the pen pill), steadies a
  shaky hand while you write. Each pen keeps its own setting, and every pen
  starts at 0%, off. Around 5-20% already smooths a wobble without rounding
  small letters; higher settings let the settled ink trail the pen by up to
  ~2 mm and round off small loops. Ink already on the page is never changed.

### Changed

- **The toolbar never scrolls sideways.** When it runs out of room, the least
  used buttons fold into the ⋯ panel (the calculator first, then PDF,
  recording, pictures, and so on); undo, the pen, the eraser and the tool in
  hand always stay.
- **Notebook settings** (the gear) lead with the notebook itself and group the
  rest, and **New notebook** has Create on the left and one round cross on the
  right (by Oskar, #31 and #32).
- Notices such as "Part of this stroke is outside the page" move to the top of
  the page when the text bar sits near the bottom, so they never cover it.
- The page sidebar's header is solid, and the thumbnails fade out under it.
- Dropdown arrows are a little smaller, with a little more room before them.

### Fixed

- Zoomed in, opening or closing the page sidebar or the Ask panel jumped to
  another page when the pages run across.
- Switching to another app and back could show a different page.
- A system gesture (switching apps with four fingers, Control Center, going
  home) no longer moves or turns the page on its way out.
- Small handwriting, such as a 1 with its tick, snapped to a triangle (#36).
- Renaming a notebook in its settings showed the old name in the dialog when
  the notebook has its own folder; a page header with `{title}` and the
  thumbnails also kept the old name until the notebook was reopened.
- Settings: changing a saved pen's width or colour now updates its label and
  the "Save the pen in hand" row; "Write practice page" brings up "Learn now"
  without reopening the settings; Custom colors marks entries that are not
  hex colours instead of dropping them silently.

## [2.3.0] - 2026-10-18

### Changed

- **The toolbar moves like an Apple app.** The selected tool's square slides
  between tools on a spring, and option pills grow out of their button. A
  first tap on a tool picks it; a second tap opens its options, for every
  tool (the Table button too). The pen button is its own preview: the pen in
  hand, its nib in the ink colour, over a mark as thick as it writes.
- **Undo and redo say what they took back**: "Undid: Change shape style",
  "Redid: Add page".
- **Text holds still while zooming.** Text boxes no longer wiggle during a
  pinch, and a notebook with hundreds of text boxes pinches smoothly. A
  lasso resize keeps text sizes to one decimal, and the text size menu has
  a slider over every size from 12 to 400.
- **Ask… is one entry in the AI menu**, in place of the two Transcribe
  entries (transcription stays as commands).
- **Notebook settings (the gear) are this notebook's own.** Pages (scroll
  direction, page numbers, header), a new **Read-only** switch (nothing
  writes, erases or changes the pages; you can still scroll, search and
  export), and the notebook's name (renaming it, and its own folder) with its
  pages, size, dates and folder. Where new files are saved moved to
  FineNotes' settings, Advanced, for every notebook without a folder of its
  own.
- **The More panel scrolls instead of cutting off rows** on a short screen.
- **The Shape tool starts at the square.** Its auto-shape button is gone;
  the pen's Auto shape switch still turns a drawn shape clean.
- **Everything new is a notebook.** The New notebook dialog no longer offers
  a single page. Pages you already have still open, and their page menu can
  still turn one into a notebook.

### Added

- **Correct what Grape misread (test).** Settings → Handwriting → "Underline
  words it may have misread": after a page is read on the device, words not in
  a word list get a wavy underline. Tap one with a finger to type what it says,
  confirm it, or ignore the word. Each answer, ink included, is kept in the
  plugin's handwriting folder, and Learn my handwriting learns from it. Needs a
  word list (`handwriting/words.txt`); off by default.
- **Tables you type in.** Pick Table in the Shape tool and drag one out.
  With the Text tool, tap a cell to type; Tab moves to the next cell (past
  the last, it adds a row). A bar above the table adds and deletes rows and
  columns and turns the header row on or off, and the cell edges drag to
  resize. The lasso takes a table whole (move, resize, turn, copy), and its
  "what to include" list can leave tables out.
- **Shapes with style**: a fill, dashed or dotted lines, rounded corners,
  and open or filled arrowheads on lines.
- **Text styles**: Title, Heading, Subheading, Body, Caption and Label from
  a Style menu in the Text pill; padding inside a box, capitals, and more
  border widths and corner shapes.
- **Stickers.** A built-in pack of 28 (arrows, labels, washi tape, icons,
  doodles) that takes any colour, and your own collections from a stickers
  folder in the vault. "Save as sticker" turns a lasso selection into one.
  A picture, sticker or not, can sit in front of the ink and be made
  see-through.
- **A calligraphy pen**: a flat nib whose line is broad across it and a
  hairline along it, as an italic hand is written.
- **Paper in any colour.** The template picker sets the paper colour, the
  line colour (both from FineNotes' own colour mixer, or a swatch) and the
  line spacing, from Tight to Wide.
- **Page tabs, a header and page numbers.** Add page tab in a page's menu
  puts a coloured tab on the notebook's edge that opens the page. Notebook
  settings prints a header (with the title and page number if you like) and
  page numbers on every page but the cover, in exports too.
- **Comments on pages.** Hold on a page (or use the lasso's ⋯) and pick
  Comment: a note pinned to that spot, to read, edit, resolve or delete.
  Comments stay out of thumbnails and exports.
- **Ask is a chat, beside the page or over it.** Questions and answers in a
  thread, with Copy and Insert as text box under each answer. Pick up to 10
  pages with thumbnails, attach PDFs, pictures and text files (the
  notebook's own PDFs are offered), save a chat to the notebook's AI chats
  folder and open it again later. A chat survives closing it. On the iPad
  the field stays above the keyboard.
- **Ask can work in the notebook.** With Anthropic, OpenAI, Gemini,
  OpenRouter or a custom endpoint that supports tools, the AI can read and
  search the notebook, add text boxes, tables, pages and practice pages,
  draw on a page, title, bookmark and move pages, and mark or comment on
  your work. Each change is one undo step, and the chat lists what it did.
- **Recordings show Transcribe only when your AI set up can transcribe
  speech**, and say what is needed otherwise.
- **Links in PDFs work.** Tap a link on a PDF page with a finger: a
  planner's month tab or index entry goes to the notebook page showing that
  page of the PDF, and a web address opens. Links stay on every page the PDF
  is on, including papers from My templates.
- **Save page as template**, in the ⋯ panel and the command palette: the
  page as it looks becomes a paper in My templates.
- **Popular and new templates.** The gallery shows how often each template
  has been downloaded and sorts by Popular, New or A–Z. Downloads are
  counted by GitHub; nothing about who downloaded is sent anywhere.
- **A gallery to browse, like Goodnotes'.** Covers in a grid, with search and
  categories; a tap opens the template's own page, with every page of it to
  swipe through, its description, tags and licence, and Add to My templates.
- **Delete a template** from My templates: its ⋯ has Delete template (and
  Share…). It goes to the trash; notebooks that use it keep their own copy.
  The New notebook dialog shows every built-in paper section open.
- **Share a template with everyone.** Share… in My templates, Share yours…
  in the gallery, or the command: give it a name, category and licence, and
  the gallery's submission form opens on GitHub filled in. Attach the file
  there; a bot checks it, makes its preview and opens the submission, and
  once reviewed it is in every FineNotes gallery.
- **Community templates where you choose paper.** My templates, in the
  template picker and now also in the New notebook dialog, opens with a
  Community… card for the gallery. In New notebook a template is a whole
  notebook: the cover you chose, then every page of the template, its links
  working.
- **FineNotes' own template gallery**, on GitHub
  ([Joost-8/FineNotes-templates](https://github.com/Joost-8/FineNotes-templates)):
  Browse template gallery opens it unless another gallery is set, with a
  Cornell notes page and a linked weekly planner to start. Anyone can add
  theirs with a pull request; each is checked and reviewed.
- **The template gallery takes papers.** A gallery entry can be a PDF, PNG or
  JPEG paper (added to My templates) or a notebook; it can also link to its
  creator's own shop. Search and categories in the gallery; only PDF and
  picture files are accepted, checked by their contents, 40 MB at most.
- **My templates.** Bring in a PDF or a picture once (From files… or From
  vault… at the top of the template picker) and every page of it is a paper,
  next to the built-in ones: a 12-page planner is twelve papers. A notebook
  that uses one keeps its own copy beside it.
- **A notebook's folder is the notebook.** A new or imported notebook gets
  `Physics/` with the notebook inside, next to Images, Recordings,
  Transcripts, AI chats and Exports (Settings → "Give new notebooks their own
  folder", on by default; the New notebook dialog no longer asks). In the file
  explorer that folder shows as the notebook: tap its name to open it, or
  its arrow to see its files. Renaming the folder renames the notebook, and
  the other way round. Notebooks get a notebook icon, and the folders inside
  one an icon for what they hold (Settings → "Show notebook folders as
  notebooks", on by default).
- **A Files tab in the page sidebar**, in place of Audio. A dropdown picks
  what to list: Recordings (play and transcribe, as before), Pictures and
  PDFs (each with its pages; a tap turns to it), Transcripts, AI chats or
  Exports. Only the kind picked is listed, and only while the tab is open;
  pictures are listed by name, never decoded.
- **A folder for recording transcripts.** Notebook settings has a
  "Recording transcripts" row; empty, a transcript still goes next to its
  recording. Search also reads a transcript-server sidecar from a notebook
  folder's Transcripts.

## [2.2.1] - 2026-10-17

### Added

- **A welcome for new users.** The first time FineNotes runs in a vault with
  no notebooks, it offers a tour notebook, the importer, or a new notebook.
  The tour is made of FineNotes itself: text boxes, shapes, tables and ink
  you can select, move, recolour and erase. A contents page of links leads
  to the essentials (writing, the toolbar, pens, pages) and then a page per
  feature, each with examples and a "Try it" space: loops to erase, a star
  to circle, a house to lasso and turn, and how to bring notebooks over from
  other apps. The command **Show the welcome** brings it back.
  A vault that already has FineNotes settings or notebooks, such as a second
  synced device, is not greeted.

- **Import from more apps (beta).** Besides Goodnotes and Notability, the
  import dialog reads Noteful (`.noteful`), Xournal++ and Xournal (`.xopp`,
  `.xoj`), Saber (`.sbn2`, `.sbn`, `.sba`), reMarkable (`.rmdoc`, `.rm`),
  Supernote (`.note`, each page's handwriting as a picture) and FreeNotes
  (`.freenotes`), and any app's PDF: its pages become the paper, and its ink
  and highlight annotations become ink you can edit. A backup `.zip` may
  hold any mix. Thanks to [@OskarRabenda](https://github.com/OskarRabenda).

- **Copy home screen link**, in the **More** (⋯) panel: a link that opens
  the notebook straight from outside Obsidian. Paste it into a Shortcuts
  shortcut's **Open URLs** on an iPad or iPhone and add the shortcut to the
  Home Screen, or keep it as a bookmark on a computer.

### Changed

- **A new import dialog**: a drop zone with the file picker in it, the
  vault as a second source, what comes over, the folder to save to, and
  "How do I export?" with each app's own steps (Goodnotes' several notebooks
  or whole folders as one .zip, Notability's Auto-backup, and the rest).

- **An ink-coloured cursor on a computer.** Over the page, the pen now
  shows a dot in its ink colour, as wide as it writes at the zoom in use,
  with a thin white rim so it shows on any paper. While you write it
  shrinks to a tiny point, so it never hides the ink. The highlighter shows
  a slim see-through bar in its colour, and the laser pointer a glowing red
  point. The "Crosshair cursor" setting is now "Cursor over the page": Ink
  dot, Crosshair or Arrow. If you had the crosshair on, you get the ink dot;
  if you had it off, you keep the arrow (FineNotes#27).

## [2.2.0] - 2026-10-15

### Added

- **Page names under the thumbnails.** In the page sidebar and the page
  overview, a page shows its title from the contents beside its number,
  or else its topmost heading, cut short when it does not fit. A page with
  more entries in the contents shows how many ("+2"); tap its name to list
  them all and go straight to one.

- **Borders and rounded corners for text boxes.** The Text tool's new
  border button, next to the fill, gives a box a thin, medium or thick
  border in any colour, and rounded corners for its border and fill. The
  text keeps clear of a thick border, and thumbnails, exports and page
  embeds show the box as the page does. Goodnotes notebooks keep their
  bordered and rounded text boxes as one box with its text, instead of an
  outline drawn around a separate box; diamonds and other polygons still
  come over as outlines.

- **Resize a lasso selection by its corners.** Drag a square handle on the
  selection's frame to make everything in it bigger or smaller, with the
  aspect kept and the opposite corner holding still. Handwriting gets
  thicker or thinner with it, pictures keep their turn, and text boxes
  scale their text. One undo puts it all back
  ([#23](https://github.com/Joost-8/FineNotes/discussions/23)).

- **Rotate a lasso selection.** A knob hangs below the selection's frame,
  as below a picture: turn it and everything selected turns about the
  middle, snapping to quarter turns as it passes them. Handwriting and
  shapes turn, pictures turn with their own rotation, and text boxes go
  round with the rest but stay upright, so they still read across the
  page. One undo puts it all back.

- **Flip pictures and selections.** A picture's ⋯ menu has Flip horizontal
  and Flip vertical; the picture mirrors in place, keeping its crop and its
  turn, and the file is never touched. A lasso selection's ⋯ menu has them
  too: ink is mirrored, pictures flip, and text boxes move to their
  mirrored place but still read forwards. Pictures that were flipped in
  Notability now come over flipped.

- **Dark pages, for writing at night** (#25). Settings → Pages and
  notebooks → Page appearance: Light, Dark, or Match Obsidian's theme; the
  notebook's ⋯ menu switches between dark and light pages in one tap. The
  paper turns dark and ink light, keeping its colour: black ink shows
  near-white, dark blue light blue, red stays red, and the highlighter
  still reads as a highlighter. Coloured paper and light covers keep their
  hue, darkened; a page that is already dark, such as a navy cover, is left
  as it is. Pictures are never inverted. PDF pages turn dark too, keeping
  their colours; switch off "Dark PDF pages" for slides that are dark
  already. Only the view changes: your ink is saved, exported and printed
  in its true colour, and the colour picker shows true colours. White ink
  stays the colour of the paper, so it disappears on dark pages as it does
  on white ones. Thumbnails and page embeds in notes follow the setting.

- **Drag pages to reorder them** in the page sidebar. With a mouse or the
  Pencil, press a page and drag; with a finger, rest on it a moment, then
  drag, so a swipe still scrolls. The page lifts and follows you, a bar shows
  where it will land, and the panel scrolls when you near its top or bottom.
  Letting go outside the panel, or Escape, puts it back. One undo step, and
  the page you were reading stays in view. Under "Bookmarks only" a page
  lands next to the bookmarked page you drop it by.
- **See all pages at once.** The new button at the top left of the page
  sidebar grows it into a grid of every page over the whole notebook. Tap a
  page to open it; the button again, or Escape, goes back. Pages drag to
  reorder here too.
- **Work on several pages together** in that grid: tap Select (or
  Shift/Cmd-click on a computer), tick pages, then move them to the start or
  end, duplicate, bookmark, export or delete them, or drag them as one block.
  Deleting asks first, and each action is one undo step.

- **Saved pens.** Keep up to eight pens, each with its own type, colour and
  width (the highlighter too), and pick one from the star in the pen's
  options or with the keys 1 to 8. Change, reorder and delete them in
  Settings → Pens and shortcuts, or save the pen in hand there or from the
  star. A fresh install has blue, red and green, a broader blue, black, a
  fine black, a purple brush and a yellow highlighter (FineNotes#24, #25).
- **Type a stroke width.** The stroke width popover takes a width in mm,
  from 0.20 to 5 mm, to a hundredth (FineNotes#24).
- **Shortcuts for pen tablets and keyboards** (FineNotes#25). A held key
  lasts for that one stroke, and none of them act while you type:
  - hold Shift while writing to erase, with the eraser's own settings;
  - hold Ctrl (Cmd on a Mac or an iPad) while writing to lasso;
  - hold Alt (Option) and draw up to zoom in, down to zoom out, about the pen;
  - Ctrl/Cmd+A selects everything on the page, and Delete then clears it in
    one undo step;
  - W picks the pen, as P does, and L the new laser pointer.
- **Laser pointer.** A red trail that fades behind the pen, for pointing at
  a page; nothing it draws is kept. Press L, or pick it in the pen type
  menu (FineNotes#25).
- **Stylus buttons.** A tablet pen's eraser end erases, and its side button
  erases, lassos, moves the page or does nothing, as set in Settings → Pens
  and shortcuts. Neither opens the right-click menu (FineNotes#25).
- **Move the page from beside it.** With a pen or a mouse, drag in the
  margin or the gutter beside the pages to scroll, with a fling, as a finger
  does (FineNotes#25).
- **A crosshair cursor** over the page while a pen, the highlighter or the
  laser is in hand, on a computer. It can be switched off in the settings
  (FineNotes#25).
- **Pick a colour from the page.** Every colour picker (pen, highlighter,
  shapes, text, a text box's fill, and the lasso's Colour) has an
  eyedropper: tap it, then tap the page with the Pencil, a finger or the
  mouse. A tap on ink, a shape or a text box takes that element's own
  colour; anywhere else (the paper, a picture, a PDF page) the colour under
  the tap. A loupe shows the colour before you lift, and the colour is kept
  with your recent ones. With dark pages on you still get the true colour,
  not the darkened one you see. Escape, ✕ or a tap off the page cancels,
  and a text box being edited stays in editing. On a computer, "From
  screen" picks a colour from anywhere on the screen.
- **See the shortcuts without leaving the notebook.** Press ? (or pick
  "Keyboard shortcuts" in the notebook's ⋯ menu, or the command "Show
  keyboard shortcuts", which can have its own hotkey) for a pop-up with
  every keyboard and stylus shortcut, grouped as in the settings. ?,
  Escape or a tap outside closes it.

### Changed

- **Notebooks open with the pen you last wrote with**, in any notebook and
  after a restart: its type, colour and width (FineNotes#24).
- **Settings sections fold.** Tap a section's heading to fold or unfold it;
  the settings remember which are open, also after a restart. At first only
  "Writing and tools" is open. Search still finds every setting, and opens
  the section of the one you pick.
- **A clearer shortcut list.** "Keyboard and stylus shortcuts" is grouped
  (tools, pens, selection and editing, view and zoom, stylus), with each key
  drawn as a key cap in Obsidian's own style: ⌘, ⌥ and ⇧ on a Mac or an
  iPad, Ctrl, Alt and Shift elsewhere. It starts folded; tap its row to
  show it.
- **The saved-pens star moved to the far right of the pen's options**, after
  the auto-shape switch: the pen, widths and colours come first.
- **A highlight drawn along a line becomes a straight line** when you lift
  the pen, from where you started to where you stopped, however your hand
  wavered, as in GoodNotes. While you draw, the highlighter follows your
  hand like any pen; a curve, a corner or a zigzag over several lines stays
  exactly as drawn. "Straighten highlighter strokes" (on by default).
- **Each pen keeps its own width**, as it keeps its colours: a wide
  highlighter and a fine fountain pen stay that way when you switch between
  them. A pen you have not set a width for starts with the one in hand.
- **The lasso edits text, as in GoodNotes.** Tap a text box with the lasso
  (Pencil or finger), or with a finger whatever pen is in hand (the lasso is
  then picked): the box shows its handles and its text options float beside
  it, with no keyboard. Colour, size, font, fill, border, lists and delete
  act on it straight away. Tap it again to type, the lasso still in hand;
  hiding the keyboard keeps it selected. Tap beside it to let go, and the
  pen comes back if it was the pen you came from. The Text tool is for
  making new boxes.
- **Pens write over text boxes.** With a pen, the eraser or a shape, the
  Pencil no longer opens a box's keyboard, and links in boxes still open on
  a tap.
- **The text options float by their box**, as GoodNotes' text bar does:
  under a selected box, over a box being typed in, and on the other side
  when there is no room, following the box as the page scrolls or zooms.
  Without a box it is back under the tool bar.
- **The box you type in stays in view**: the page scrolls it above the
  keyboard when the keyboard comes up, changes height or the text grows,
  with room for the text options over it. With a floating or small keyboard,
  or a hardware one, it still rises into the top part of the screen.
- **"Drag to size text boxes" moved to Settings** (Writing and tools), out
  of the text pill: it is a way of working, set once, not a style of a box.
- **A finger tap on a picture selects it**, whatever pen is in hand: the
  lasso is picked and the picture shows its handles to move, resize and
  turn it. The Pencil keeps writing over pictures as before.
- **The eyedropper reads more of the page.** On a text box it picks the
  border's colour on the border, the fill's between the letters and the
  text's on the text; ink showing through a box gives the ink's colour.
  Ink of every pen type, the highlighter included, gives its own colour.

### Fixed

- **The pen button picks the highlighter when that is your pen type.**
  Coming back to the pen (from the lasso, text, the eraser) with the
  highlighter chosen wrote ordinary pen ink in the highlighter's colour:
  solid bands that hid the letters, and never straightened. It now writes
  highlighter strokes, which multiply over ink, typed text and PDF pages so
  everything under them stays readable, and straighten on lift.
- **A selected text box's options step aside while the page moves**, as in
  GoodNotes: a real scroll or zoom fades them out, and they fade back in by
  the box once the page has settled, if the box is still in view (at least
  half of it). A nudge (under 24 screen px, or a pinch under 6 %) leaves
  them by the box. With the Text tool pinned they stay, under the tool bar.
- **A text box scrolled out of sight lets go of its frame**, as in GoodNotes:
  once no part of it shows, its frame, its options and the keyboard go, and
  scrolling back does not bring them back. The box is remembered, though:
  tap it again, without changing tools or tapping anything else first, and
  you are typing in it straight away. A tap anywhere else (which also brings
  back the tool you had before the lasso), another tool, an undo, going to
  another page or a reload forgets it, and a tap selects it first again.

## [2.1.0] - 2026-10-13

### Added

- **Feedback and community** in the settings: open Discussions for ideas and
  questions, report a bug, and follow FineNotes on X, Instagram, TikTok and
  YouTube. The links open in your browser; nothing is sent from the plugin.
- **The highlighter snaps to a PDF's text.** Start a highlight on the words
  of a PDF page and it covers whole words, line by line, as neatly as in a
  PDF reader; start it anywhere else and it draws freehand as before. A
  scanned page without text stays freehand.
- **Copy the text you highlighted.** After a highlight snaps, Copy puts its
  words on the clipboard. Lasso any highlight on a PDF page and its menu has
  Copy text, and the command "Copy highlighted text on this page" copies all
  of them at once.
- **Embed a notebook page in any note.** `![[Physics.notebook#page=3]]`
  (or `#Page 3`, `#p3`, as "Copy link to page" writes it) shows that page,
  paper or PDF slide, pictures, text and ink, at the note's width, in reading
  view and live preview. `|300` sets a width. Tap the page to open the
  notebook there. `![[Physics.notebook]]` shows the first page and opens the
  notebook as any link does. It follows the notebook as you write, and a page
  that does not exist shows as a plain link.
- **Hold a finger on the page for Paste, Text box and Select all**, with any
  tool, as in GoodNotes. Paste puts ink you copied with the lasso, a picture
  or text from another app where your finger was. On the iPad, the system
  may ask you to tap its own "Paste" first. On a computer, right-click the
  page; Cmd/Ctrl+V now also pastes copied text as a text box.
- **Import notebooks from Goodnotes and Notability (beta).** "Import from
  another app…" in the New notebook dialog, or "Import notebook (beta)…" in
  a folder's menu, turns a `.goodnotes` or `.note` export, or a backup
  `.zip` of them, into FineNotes notebooks: pages, PDFs, ink, text and
  pictures. You can pick several files at once. The files you import from
  are not changed; check the notebook afterwards, since neither app
  publishes its format.
- **New sliders** for the pen width and the eraser size, with a preview of
  the size.

### Changed

- **Tool options come back the way you left them.** Tuck the pen's options
  away, pick the eraser, and the pen returns with its options still tucked
  away, whether you tap it or it comes back on its own after one use. Each
  tool remembers this for itself.
- **Headings inside a page stay with their page.** In the Contents tab, a
  page added to the contents folds away the headings inside it; headings
  inside a page without a title are listed on their own. Neither nests under
  the title of an earlier page any more.
- **Reading handwriting on the device is marked as a beta**, in Settings,
  in the AI menu and above what it reads: it misreads some words, so check
  the text before relying on it.
- The "Read handwriting on this device" setting names the model it uses:
  Grape (handwriting recognizer model).
- **Saving no longer pauses your writing in long notebooks.** Only the pages
  you changed are prepared again, and the file is compressed in the
  background, so a save costs about the same in a 200-page notebook as in a
  10-page one.
- **Long notebooks are lighter.** They open about twice as fast, the page
  sidebar lets go of thumbnails you have scrolled past, and erasing and
  searching no longer slow down as a notebook grows.

### Fixed

- A notebook of a few hundred pages no longer reopens read-only after it
  saved without trouble.

- Links in a notebook, handwritten or typed in a text box, keep working
  when the note or heading they lead to is renamed or moved. Obsidian
  updated them in the notebook's links list, but the notebook's next save
  put the old name back; now the notebook takes the new name from the list
  when it next opens, or at once if it is open.
- Reading handwriting on the device no longer makes Obsidian restart over
  and over on some iPads. A short level line, such as a minus sign or a
  fraction bar, could take all of the memory (#22).
- A page whose reading took the app down, failed or timed out is no longer
  read again at every start or after every edit; it waits until you change
  it.
- Reading a page with thousands of strokes is much faster.

## [2.0.0] - 2026-10-12

Thank you for all the feedback and support. FineNotes has passed 500
downloads and 100 installations, and this is its biggest update yet.

### Grape: handwriting recognition on your device

FineNotes now includes **Grape**, its own handwriting recognition model. It
runs locally, on your iPad or computer, offline: your handwriting never
leaves the device, and no account or API key is needed.

- **Search finds your handwriting.** A few seconds after you stop writing,
  the page is read and its text goes into the notebook's text layer, so
  notebook search and Obsidian's search find it.
- **Grape gets much better when it learns your handwriting.** Choose "Teach
  it your handwriting" in the AI menu: FineNotes makes a practice file with
  lines to copy (about 8 minutes), then learns from it on your device in a
  few minutes, in the background. It keeps the result only if it reads your
  own test lines better. On the developer's handwriting it went from 18 % to
  6 % of characters wrong. There are three sets of practice lines, and each
  set you write makes it better.
- **Titles and links from your ink.** "Add to contents" and "Link to…" fill
  in the lassoed heading or word as Grape reads it.
- **Handwritten `[[links]]`.** Write `[[Note]]` by hand and it gets a dashed
  underline; tap it with a finger to make it a link.
- **The AI menu starts with it.** The sparkles button now opens on
  "Handwriting · on this device": read this page, and learn your
  handwriting.

Grape is a work in progress. It still needs more training on more real
handwriting, which is now what holds it back most. It is open source under
the Apache License 2.0, and published on its own at
[Joost-8/Grape](https://github.com/Joost-8/Grape). Because the model is built
into the plugin, FineNotes is a larger download than before (about 6 MB).

### Added

- **Tools for lined paper**, after Stylus Labs Write
  ([#20](https://github.com/Joost-8/FineNotes/issues/20)). They work on
  ruled, legal, Cornell, column, margin, to-do, title, handwriting and
  meeting-notes pages; on other pages they fall back to the normal tool and
  say so.
  - **Erase by line**, a third eraser mode. A pass along a line erases
    whole words as far as it goes, with their commas, full stops and i-dots,
    and never touches the line above or below. A pass down the margin
    erases whole lines.
  - **Select by line**, a third lasso type. Drag from one word to another,
    as you select text: the rest of the first line, every line in between,
    and the last line up to the pen. The highlight runs from rule to rule.
  - **Insert space.** With Select by line, a small up-and-down arrow sits
    in the margin of every line. Drag one down to push that line and
    everything below it down by whole lines (pictures, text boxes, shapes
    and highlights included), or up to close empty lines. Ink pushed past
    the bottom flows onto the next page, or onto a new page with the same
    paper. One undo puts it all back.
- **Headings inside a page, in the contents.** Lasso a heading and choose
  "Add to contents" (in the selection's ⋯ menu) to list it in the Contents
  tab, under its page's title; a ribbon marks it at the page's left edge.
  Tap it to go to that line. Headings fold away under their page title.
- **Handwritten links.** Lasso some ink and choose "Link to…": a note, a
  heading in it, or a web address. The ink gets an underline; tap it with a
  finger to open the link. Links show up in Obsidian's backlinks and graph.
  A linked word is erased whole, never in part.
- **Links in text boxes.** Type `[[Note]]`, `[[Note|shown text]]`,
  `[label](https://…)` or a web address in a text box; when you are not
  typing in it, each link shows underlined and opens on a tap.
- **An icon for each pen.** The fountain pen, ballpoint, brush and
  highlighter each have their own icon, with the tip in your ink colour,
  and the width buttons are drawn as that pen writes: tapered for the
  fountain pen, even for the ballpoint, lifting off for the brush, a flat
  band for the highlighter.
- **Five pen colours that stay.** The pen's colour row has five swatches,
  and a colour you pick stays in it. The default ink colour and your own
  colours from the settings keep their place at the front.
- **Any eraser size**, from a fine tip to a wide band, with a slider next
  to the eraser's three sizes. Thanks to
  [@OskarRabenda](https://github.com/OskarRabenda).
- **Double-tap with two fingers to undo, with three to redo.** Switch it off
  under "Double-tap with fingers to undo and redo". Thanks to
  [@OskarRabenda](https://github.com/OskarRabenda).

### Changed

- **FineNotes is now licensed under the GNU General Public License v3.0 or
  later** (it was MIT). The bundled handwriting model, Grape, stays under the
  Apache License 2.0.
- **Settings by theme**: writing and tools, pages and notebooks,
  handwriting, AI with your own key, advanced, and support. The notebook's
  settings (the gear in the toolbar) end with a button to all of
  FineNotes' settings.
- **The AI features that need an API key stay out of the way** until you
  set one up: in the AI menu they fold into one row, and in the settings
  into one "Set up an AI service" row.

### Fixed

- Typing in a text box low on a notebook's cover no longer hides it under
  the iPad's keyboard: the page moves up, as on other pages.

## [1.5.0] - 2026-10-07

### Added

- **A table of contents for notebooks.** Give a page a title with "Add to
  contents" in the ⋯ panel or in a page thumbnail's menu. Titled pages are
  listed in a new Contents tab of the page sidebar, between Pages and
  Audio: tap an entry to go to its page, and the section you are reading is
  marked as you scroll. Titles move and delete with their pages, undo brings
  them back, and a duplicated page starts without one.

### Changed

- **Smoother writing on iPads that round the Pencil's position.** Before
  iPadOS 26.2, an iPad reports the Pencil's position in whole pixels, which
  made lines wobble and loops lumpy. FineNotes now places each point of a
  line using the points on both sides of it, so loops come out round and
  lines straight; the last few millimeters of a line settle a moment after
  you draw them. iPads that report exact positions draw exactly as before.
  ([#1](https://github.com/Joost-8/FineNotes/issues/1))

## [1.4.0] - 2026-10-06

### Added

- **Finer pens.** The stroke width slider now goes down to 0.20 mm for
  the pens and the Shape tool, in 0.05 mm steps below the thinnest preset.
  The highlighter still starts at 0.41 mm. Very fine lines look grey on a
  low-resolution screen until you zoom in.
- **Hold space to move the page.** On a computer, or an iPad with a
  keyboard: while you hold the spacebar, the pen and the mouse move the
  page instead of writing. A stroke you are already drawing finishes first,
  and space still types a space in a text box.

## [1.3.0] - 2026-10-06

### Added

- **New notebook from a PDF.** A PDF's menu in the file explorer has "New
  notebook from PDF": a notebook next to it, one page per page of the PDF,
  to write on. The PDF itself is never changed. Also a command, "New
  notebook from a PDF in the vault…".

### Fixed

- **Notebooks follow the PDFs, pictures and recordings you move.** Moving
  or renaming an imported PDF (or the folder it is in) left its pages blank
  as "Missing PDF source". Notebooks now point at the new place: open ones
  at once, closed ones are updated in the background, so the fix reaches
  your other devices too. Files moved before this update, or outside
  Obsidian, are not followed. A PDF that comes back to its old place, or
  syncs in late, now shows without reopening the notebook.

### Changed

- **Imported PDFs go to the notebook's image folder.** The notebook
  settings row is now called "Images and PDFs", which is where imported
  PDFs were already saved. Left empty, they follow Obsidian's "Default
  location for new attachments".

## [1.2.0] - 2026-10-05

### Added

- **Keyboard shortcuts work after writing.** Writing moved the keyboard's
  focus off the notebook, so Ctrl/Cmd+Z and the other shortcuts stopped
  working until you clicked the page. They now work whenever the notebook
  is the active tab, and Ctrl+Y also redoes. Text fields keep their own
  shortcuts.
- **Drag the scroll indicators.** On a computer, the scroll indicators at
  the right and bottom edge can be dragged to scroll directly. On a tablet
  they stay a readout, so a hand resting on the edge of the page never
  grabs them.
- **Return to the pen.** Two optional settings, both off by default, for
  the eraser, lasso, text and shape tools: picking the active tool again
  goes back to the pen or highlighter you used before, and "Return to pen
  after one use" goes back after one eraser stroke, one shape, one text
  edit, or once you are done with a lasso selection (a click outside it, or
  deleting or cutting it).

### Changed

- **Gentler mouse-wheel zoom.** One notch of a stepped mouse wheel with
  Ctrl/Cmd held zoomed by more than 3x, so two notches went from the
  smallest zoom to the largest. Each notch is now at most 15%, and a notch
  back undoes it exactly. Trackpad pinching is unchanged.
- **Small SVG pictures stay sharp.** An SVG under 64 KB is drawn from its
  vectors, so it stays sharp at any zoom.

### Fixed

- **The page sidebar works while zoomed in.** In a notebook whose pages run
  sideways, tapping another page in the sidebar while zoomed in only moved
  around the page you were on. It now goes to that page, at the same zoom.
- **The lasso's colour menu fits on screen.** With the custom colour picker
  open, the menu ran off the bottom of the screen and its last controls
  could not be reached. It now stays on screen and scrolls.

Thanks to [@Suzkapu](https://github.com/Suzkapu) for the keyboard
shortcuts, the scroll indicators, the return-to-pen settings, the wheel
zoom and the SVG drawing.

## [1.1.0] - 2026-10-03

### Added

- **Insert PDF.** A new toolbar button beside Insert image: pick a PDF from
  your files or from the vault, then import all its pages or a range such as
  `1-3, 5` (in the order you type it). The pages go in after the current
  one, with the PDF as their background, and one undo takes them all out.
  A PDF already in the vault is used as it is, not copied. This replaces
  "Scanned PDF from Files": a PDF from the Files app's Scan Documents goes
  in through Insert PDF now.
- **Drag and drop.** Drop pictures or a PDF onto a notebook, from your
  computer or from Obsidian's file list. Pictures are placed like Insert
  image; a PDF opens the page choice.
- **New notebook from the file explorer.** Right-click (long-press on the
  iPad) a folder and choose New notebook to create one there. An optional
  New notebook button beside New note and New folder can be turned on in
  settings.

### Changed

- **Exported PDFs keep the original PDF.** Pages with a PDF background now
  export with the PDF's own text and graphics, sharp and selectable, with
  your writing on top. Other pages export as before.
- **Sharp PDFs while you move.** PDF pages are now drawn in the background,
  away from the pen and the scrolling, so writing and panning stay smooth
  while a page is being drawn. Zoomed in past 2.5x, the page is drawn sharp
  in small tiles that fill in while you pan, nearest the middle of the screen
  first and a little ahead of where you are going, so small print stays
  crisp instead of going soft until you stop. Where background drawing is
  not available, FineNotes draws as before.

Thanks to [@Suzkapu](https://github.com/Suzkapu) for Insert PDF, drag and
drop, New notebook from the file explorer and the PDF export, and for the
zoomed-in PDF rendering the background tiles grew out of
([#5](https://github.com/Joost-8/FineNotes/pull/5)).

### Fixed

- **Writing over a PDF stays smooth while a page is being drawn.** Drawing
  a PDF page already paused for the pen, but only if it had not started yet;
  one already under way kept interrupting the ink. It now waits until you
  lift the pen.
- **PDF pages no longer go blank while zooming.** After a zoom, a PDF page
  showed as empty white paper until it was drawn again at the new size,
  which takes a second or more on an iPad. It now keeps showing the page as
  it was until the sharper version is ready.
- **Smoother writing on older iPads.** Before iPadOS 26.2, the iPad rounds
  the Pencil's position to a whole screen pixel before Obsidian sees it, so
  lines came out wobbly and loops lumpy. FineNotes now smooths the Pencil's
  path when its positions arrive rounded, as 1.0.1 did. iPads that report
  exact positions draw exactly as before.
  ([#1](https://github.com/Joost-8/FineNotes/issues/1))

## [1.0.3] - 2026-10-01

### Added

- **Clouds.** Draw a bumpy cloud in one stroke and hold the Pencil still: it
  snaps to a clean cloud the same size, with bumps all the way round, the
  biggest on top.

### Changed

- **A star drawn in one stroke becomes a star outline.** Draw a star the
  quick way, with its lines crossing, and hold: it snaps to the star shape,
  without the lines inside. Hand-drawn stars also snap far more reliably:
  before, only the neatest ones did.

### Fixed

- **Short arrows snap.** Drawing a line, going back a little way along it and
  holding now makes an arrow on short lines too. Before, the way back had to
  be at least 40 px, so short arrows stayed as ink, became a plain line, or
  became a thin triangle.
- **Strokes no longer break apart when the Pencil's contact flickers.** Now
  and then the iPad reports a light Pencil as lifting and landing again
  within a few milliseconds. Each flicker started a new stroke, so letters
  got gaps and dots, and a line got a step in it. A pen that lands again that
  quickly, where it lifted, now carries on the same stroke.
- **Writing in a notebook with a long PDF no longer slows down and skips.**
  With the page sidebar open, a PDF notebook kept redrawing its pages and
  thumbnails over and over, even when nobody touched it, and the pen
  stuttered. It now draws each PDF page once, at the size it is shown.
  ([#1](https://github.com/Joost-8/FineNotes/issues/1))
- **No more stutter while you write in a big notebook.** The notebook used to
  be saved every two seconds while you were writing, and saving a big
  notebook takes a moment. It now waits until the pen has been off the page
  for a second, and each save is about twice as fast. Nothing goes unsaved:
  closing the note, switching apps or 20 seconds of non-stop writing still
  saves at once.
- **Smoother writing on iPads with iPadOS 17 or older.** Before iPadOS 18.2,
  the iPad reports the Pencil only once per screen refresh, and any moment
  the app was busy turned into a straight line in the ink. Besides removing
  those busy moments, FineNotes now fills in a smooth curve between the
  Pencil's positions on these iPads. Newer iPads, which report every
  position, draw exactly as before.

## [1.0.2] - 2026-09-30

### Changed

- **Writing is smooth and steady, as in Goodnotes.** Ink used to bend into
  new curves after it was drawn: the end of every stroke was redrawn on each
  frame, and the pen's predicted path, which the iPad guesses wrong at every
  turn, drew hooks and needles that vanished a moment later. Strokes are now
  drawn by a new ink engine that only ever adds to the line, and nothing is
  drawn ahead of the pen. In screen recordings, FineNotes redrew 38% of the
  ink it drew and Goodnotes 1.5%; on test handwriting the new engine redraws
  1.7%.
- **Pressure is now an advanced setting, off by default.** Every pen draws an
  even line, the width you choose. Turn on **Pressure-sensitive pens** in the
  settings for Fountain and Brush pens that widen as you press. Notes written
  with pressure are drawn at the pen's full width while it is off, so they may
  look a little bolder; pick a smaller width if you prefer.

### Fixed

- **Strokes no longer start with a blob, and dots are as wide as the line.**
  At a light Pencil touch every stroke began as a round dot about twice the
  line's width, and an i-dot or full stop stayed that fat.
- **A resting hand no longer leaves the page moved.** If your palm touches
  down before the Pencil and nudges the page, the page goes back where it
  was the moment the pen lands. Fingers scroll and pinch exactly as before.

## [1.0.1] - 2026-09-26

### Fixed

- **The highlighter is back in the pen menu.** Tap the nib at the start of the
  pen options and choose **Highlighter**. Since 0.1.2 the menu offered only
  the three pens, so without a keyboard (press **H**) there was no way to it.

### Changed

- **The README explains how to use FineNotes**, tool by tool, and the plugin's
  description now says what people search for: handwriting, Goodnotes, iPad.
- **Two stylesheet details the plugin review flagged:** the width slider's
  wedge is drawn as a small SVG instead of with a clip path, and the
  reduced-motion rules no longer need `!important`. Nothing looks different.

## [1.0.0] - 2026-09-26

The first public release, as FineNotes.

### Changed

- **GoodObsidian is now FineNotes.** Obsidian's plugin directory does not allow
  "Obsidian" in a plugin's name, so the plugin has a new name and id
  (`finenotes`). Your notes open exactly as before.
  - The first time FineNotes starts, it picks up your settings from GoodObsidian.
  - Custom hotkeys have to be set again: Obsidian ties them to the plugin's id.
  - If you installed GoodObsidian with BRAT, add `Joost-8/FineNotes` instead, and
    remove the old plugin once FineNotes is running.

## [0.10.0] - 2026-09-25

The groundwork for the public release: every part of GoodObsidian that still
came from InkedMark, the plugin it started from, has been rewritten. Notes,
settings and keys carry over unchanged.

### Removed

- **Handwriting blocks inside ordinary notes.** The ` ```goodobsidian `
  blocks (and InkedMark's ` ```inkedmark ` ones) are no longer drawn or
  edited; an existing block now shows as a code block, with its data intact.
  The **Insert inline handwriting** command is gone. Handwriting lives in
  notebooks and single pages, and a link can point straight at a page.
- **The ink preview in embeds.** `![[Notes.notebook]]` now shows as an
  ordinary note embed. The old preview drew every page on top of each other.
- **On-device recognition** (TrOCR), the experimental desktop-only
  recognizer. A vault that had it selected falls back to Manual.
- **Obsidian before 1.13.** GoodObsidian now needs Obsidian 1.13 or later.

### Fixed

- **Transcribing no longer touches your own text.** Writing a transcription
  into a note used to squash every run of blank lines in the rest of the
  note to one; only the transcription block and its edges change now.
- **Automatic transcription with your own server.** It only ever started
  after you had agreed to send pages to a _cloud_ service, so with a
  self-hosted endpoint it never ran. It now asks the same question the
  consent prompt does.

### Changed

- **Clearer wording** for command names, notices, error messages and the
  settings' descriptions, and a reworded transcription prompt. Command ids are unchanged, so your hotkeys
  keep working.
- **Settings follow the plugin through a change of id.** If the plugin is
  ever installed under a new id, its first start picks up the settings saved
  under the old one.

## [0.9.0] - 2026-09-25

A new look, before the public release: GoodNotes' layout with a calmer,
Notability-like finish, in the colours of whatever Obsidian theme you use.

### Changed

- **A quieter toolbar.** The bar is your theme's own surface with a thin
  line under it, not a block of accent colour, and its icons are grey line
  icons. Only the tool you are using lights up in your accent colour.
- **The writing tools sit in the middle.** Pages, search and AI are on the
  left with Undo and Redo; lasso, pen, eraser, text, shapes, image and the
  microphone are centred; Add page, Share, ⋯ and the notebook's settings
  are on the right. On a narrow pane the tools simply follow the left
  group.
- **The options bar slides away.** Tap the active tool again and its
  options slide up behind the toolbar; tap it once more and they slide
  back.
- **Rounder, lighter panels.** Popovers, menus, sheets and dialogs have
  softer corners, a hairline edge and softer shadows; selected controls sit
  in neutral wells, the chosen one ringed in your accent.
- **The page counter reads "2 of 12".**
- **"Pin Text tool" is labelled again** in the text options (the label
  gives way to the icon on a narrow pane).

### Added

- **A new custom colour picker.** Pick the shade from a square and the hue
  from a slider, see its hex value, and add it with one tap. "More colours"
  in the pen options is now a "+".
- **Bookmark from the page sidebar.** Every page shows a ribbon at its top
  right; tap it to bookmark the page, tap it again to remove the bookmark.

### Fixed

- **iPad: toolbar and options at their real size.** Obsidian pads every
  plain button 20 px a side on the iPad, which made each toolbar button
  60 px wide and the pen and eraser options far wider than designed.
- **The audio player's scrubber** was a thin 6 px strip only 100 px wide; it
  now spans the player with a fingertip-tall target.
- **The page sidebar's filter chip** takes your accent colour; it was always
  purple.
- **Colour swatches in the pen options** were ovals; they are discs again.
- **Small buttons are easier to hit:** a thumbnail's ⌄, the sidebar's ✕, a
  recording's remove button and the edit button on handwriting in a note
  now take a fingertip-sized tap without looking bigger.

## [0.8.1] - 2026-09-25

### Added

- **Choose where PDF exports go.** The toolbar's settings button (the
  gear) has a new **PDF exports** row: pick or type a folder and this
  notebook's exports are saved there, the folder made on the first export
  if it is not there yet. Left empty, they go next to the note, as before.
  The Export as PDF dialog says where the file will go.
- **An Exports folder for new notebooks.** "Create a folder for it" in the
  New notebook dialog now makes an **Exports** folder next to Images and
  Recordings, and the notebook's PDF exports go there.

### Fixed

- **Scribble to erase works on longer words.** A scribble with slanted
  strokes moving across a word — the usual way to scribble something out —
  was often left as ink over a longer word ("whats", "chimey" in the test
  recording). It now erases, and so does a sawtooth scribble (up at a
  slant, straight back down), which could be taken for loops.

## [0.8.0] - 2026-09-25

A round of polish after a close look at what makes GoodNotes feel smooth.

### Added

- **Back where you left off.** A notebook reopens on the page you were
  reading, at fit zoom, on each device. Back and Forward return to the page
  you were on too.
- **Page jumps glide.** Going to a page (thumbnails, search, Go to page,
  Page Up/Down) slides there in the same short time however far it is.
- **Undo shows what it undid.** If the change was on a page you cannot see,
  the notebook glides there first. Undo and Redo grey out when there is
  nothing to undo or redo.
- **Quieter page.** The page counter, the zoom level (new: "81%", where
  100% is real paper size) and thin scroll bars appear while you scroll or
  zoom, then fade away.
- **The page sidebar slides** in and out, and the page moves beside it.
- **The toolbar moves.** Buttons dip when pressed, the options bar glides
  to its new width when you change tools, and menus fade in.
- **Text boxes: tapping beside one keeps it selected.** The first tap
  outside stops typing but leaves the box selected, with its handles; the
  next tap lets it go.
- **The lasso keeps its loop.** The selection is outlined by the smoothed
  loop you drew, not only a box, and the outline moves with it.
- **Tap your colour again to change it.** The chosen colour wears a small
  ▾; tapping it opens the colour picker for it.
- **Stroke widths in millimetres,** and **More widths** has a slider over
  the whole range and a reset to your default width.
- **Copy link to page** in a thumbnail's menu, the ⋯ panel and the command
  palette: a link that opens the notebook on that page.
- **Arrow keys** scroll up and down with a keyboard attached.
- **Ink outside the page.** A stroke that runs well off the page (where it
  is kept but cannot be seen) says so, with an Undo button.
- **Frosted controls.** The page counter, zoom level and popovers let the
  page show through, blurred.

### Fixed

- Opening the page sidebar or rotating the iPad while zoomed in no longer
  jumps to a different place in the notebook.

## [0.7.4] - 2026-09-25

### Added

- **Any colour, everywhere.** Every colour choice — pen, highlighter,
  shapes, text colour, a text box's fill and the lasso's recolour — opens
  a picker with 26 common colours, your recent custom colours, and
  **Custom colour…**: mix one from red, green and blue with three sliders
  and tap **Use**. The pen toolbar has a colour wheel next to its three
  quick colours for it.
- **Shape colour.** The Shape toolbar has its own colour (a black disc
  until you pick another), so shapes and tables no longer take the pen's.
- **Auto shape for the pen.** A new toggle at the end of the pen toolbar:
  with it on, a stroke that is plainly a shape (line, rectangle, circle,
  triangle, arrow…) turns into a clean one as you lift the Pencil — no
  need to hold or to switch to the Shape tool.
- **Pen gestures**, as in GoodNotes: open the pen's menu (tap the pen in
  the toolbar) and choose **Pen gestures**.
  - **Scribble to erase**: scribble back and forth over writing with the
    pen and it is erased, scribble and all. One undo brings it back. A
    scribble over empty paper stays as ink.
  - **Erase shapes and highlighter**: the scribble takes shapes, tables
    and highlighting too, not only handwriting. Off by default.
  - **Circle to lasso**: draw round something with the pen, then hold the
    pen on the line you drew. The loop disappears, what it enclosed is
    selected, and you can drag it straight away with the same pen.

### Fixed

- iPad: typing a page number in the ⋯ panel's **Go to page** no longer
  happens under the keyboard, and the notebook behind no longer goes black.
  The panel rises just enough to keep the field above the keyboard.

## [0.7.3] - 2026-09-24

### Fixed

- **No more white line under a notebook cover**, on the page or in its
  thumbnails. The page's shadow was drawn with a white band that showed
  under any coloured page.
- **Shapes when zoomed in.** A small drag with the Shape tool no longer
  turns into a tap that drops a huge shape; a tap places a shape (or a
  table) that looks the same size on screen at any zoom.
- **Shapes have clean corners.** Rectangles, triangles, stars and tables are
  drawn as exact lines, without the notches that showed at their corners
  when zoomed in.
- **Writing when zoomed in.** Strokes no longer end (or start) in a round
  blob: the Pencil's lift was read as a firm press. Small handwriting keeps
  its shape, because the pen is sampled finely on screen rather than on the
  page.
- **Zoomed in, the eraser, hold-to-snap and the Shape tool's recognition
  work as they do at normal zoom.** The eraser stays the size you chose on
  screen instead of growing with the page; slow writing no longer snaps
  into a shape; a shape drawn small on the page while zoomed in is
  recognised.

## [0.7.2] - 2026-09-24

### Changed

- **Export as PDF shows the pages.** All pages shows every page as a
  thumbnail, like the page sidebar, in a grid you can scroll; This page
  shows the page large. Choose pages lets you tap pages to tick or untick
  them (Select all and None too), and **the order you tap them is the
  order they come out in the PDF** — each ticked page shows its number.
  Typing pages still works, in the same order: `5, 1-3` puts page 5 first
  and `3-1` runs backwards. Tapping a page under All pages switches to
  Choose pages without it.

### Added

- **Delete a text box** from the text toolbar: while a box is being edited,
  the red bin at the end of the toolbar deletes it, text and all. Undo
  brings it back.

### Fixed

- The page field in the Export as PDF dialog was three lines tall.

## [0.7.1] - 2026-09-24

### Added

- **Search this notebook** — the search button in the toolbar works now
  (also "Search this notebook…" in the command palette). Type a word and
  every page that has it is listed, with the words around each match; tap
  one to turn to that page. It searches typed text boxes and transcribed
  handwriting: the transcription made with AI → Transcribe, and the
  `.transcript.md` file the transcript server writes next to a note.
  Capitals and accents don't matter, and every word you type must be on
  the page. Handwriting that has not been transcribed cannot be found.
  Searching again starts from your last search.
- **Links to a page.** A link like `[[Biology.notebook#Page 3]]` (or
  `#page=3`) opens the notebook at page 3.

## [0.7.0] - 2026-09-24

### Fixed

- **Erasing part of a shape or a table keeps it straight.** What the eraser
  leaves of a rectangle, line, circle, arrow or table now keeps its sharp
  corners and straight edges; before, the pieces were redrawn as
  handwriting and their corners turned into curves. Shapes already erased
  before this version stay as they are.

### Added

- **Export as PDF**, from the new share button in the toolbar (next to ⋯)
  or the command palette: the whole notebook, the page you are on, or
  pages you choose, typed as `1-3, 5` or `8-`. Pages look exactly as they
  do on screen — paper, PDF slides, pictures, text boxes and ink — at
  about 250 dpi, at their real paper size (an A4 page is A4). The PDF is
  saved next to the notebook, never over an existing file; then Open it,
  or Share it (AirDrop, Mail, Files…) where your device offers a share
  sheet.

## [0.6.3] - 2026-09-24

### Changed

- **New file names.** A new notebook is `Title.notebook.md` and a new single
  page `Title.page.md`, so the file list shows "Title.notebook" and
  "Title.page". Notes made before this version (`Title.ink.md`) still open,
  embed and work as before; nothing is renamed. A page and a notebook with
  the same title in one folder get different names.

### Fixed

- iPad: the ✕ over the Create button in the New notebook dialog is removed
  again whenever it reappears, not only when the dialog opens.

## [0.6.2] - 2026-09-23

### Added

- **Text boxes fit their text**, as in GoodNotes: tap with the Text tool and
  the box starts small, grows sideways as you type, and wraps once it reaches
  the edge of the page. Dragging a box's resize handle gives it a fixed size.
- **Drag to size**, a new toggle in the text toolbar (off by default): with it
  on, a drag with the Text tool draws the new box's size, as before.
- **Create a folder for it**, in the New notebook dialog (off by default): the
  notebook goes in a folder named after it, next to `Images` and `Recordings`
  folders where its pictures and recordings are saved.

### Fixed

- iPad: the New notebook / New page dialog no longer shows a ✕ on top of the
  Create button.
- Reopening a folder picker now shows the folder already chosen in its search
  field, instead of an empty one.

## [0.6.1] - 2026-09-22

### Changed

- **Horizontal notebooks show one page at a time**, as GoodNotes does: the
  next page slides in only while you swipe. Zoomed in, a swipe moves around
  the page you are on and never slides onto the next one; zoom back out (to
  about the whole page) to turn pages again.

### Fixed

- iPad: typing a folder in Notebook settings no longer happens under the
  keyboard. The dialog rises just enough to keep the field above it, the
  matching folders are listed right under the field instead of over the
  toolbar, and the notebook behind the dialog no longer goes black.

## [0.6.0] - 2026-09-22

### Added

- **Bookmarks.** Bookmark a page from the new ⋯ button in the toolbar or from
  a page's ⌄ menu in the sidebar; it gets a red ribbon on its thumbnail. The
  sidebar's "All pages ⌄" chip switches to **Bookmarks only**. A bookmark is
  saved in the note and can be undone; a duplicated page starts without one.
- **A ⋯ panel**, as in GoodNotes, for the page you are on: bookmark, duplicate,
  change template or cover, go to a page by number, clear or delete it. A tap
  or swipe anywhere else closes it.
- **Recordings live in the sidebar**, in a new Audio tab beside Pages, with a
  Record button at its foot. The sidebar also has a header with a ✕.
- **Discard a recording**: the bin on the red recording pill stops it and
  throws the audio away (a recording of 30 s or more asks first).
- **Bullets and numbering** in page text boxes, from a new button in the text
  toolbar. Return continues the list; Return on an empty item ends it.
- A settings gear at the right end of the toolbar. For now it chooses where
  this notebook (or single page) saves its new pictures and its recordings:
  pick any vault folder, or type a new one to be created on the first save.
  An empty row keeps Obsidian's "Default location for new attachments". The
  choice is stored in the note, so it follows it to every device, and it can
  be undone like any other change.
- **Pull past the last page to add one**, as in GoodNotes. Keep dragging past
  the end and a ring fills; let go once it reads "Release to add page" and a
  blank page on the last page's paper is added and scrolled to. One undo
  step. Not on a single page.
- **Horizontal scrolling**, per notebook (the settings gear → Scroll
  direction). Pages sit side by side and turn one at a time: a flick turns
  one page, a slow drag settles on the nearest, and a mouse wheel or trackpad
  settles on a page when it stops. Zoomed in, a page pans freely; zoom back
  out to turn pages again. Pull past the last page sideways to add one.

### Changed

- The text toolbar is smaller (36 px controls, an icon-only pin), and "Text
  styles" is gone from it.
- The lasso's icon sits centred in its button; the recordings ⌄ beside the
  mic is gone (they are in the sidebar's Audio tab now).

### Fixed

- iPad: tapping a text box at fit-to-page zoom no longer shrinks the whole
  page into the strip above the keyboard.
- iPad: the text toolbar's menus no longer open under the keyboard. They fit
  above it, open upwards when there is more room there, and scroll otherwise.
- iPad: a notebook or page created after typing its title in the New
  notebook dialog no longer opens scrolled to the bottom. The dialog now
  guards against the keyboard the way page text boxes do: it lifts
  Obsidian's keyboard-height limit on the app while the title is typed, and
  undoes the scrolling iPadOS does to reveal the field.
- iPad: a swipe on the page no longer opens Obsidian's sidebars or File
  properties. The page now opts out of Obsidian's swipe gestures the way
  Obsidian's own graph view does (`data-ignore-swipe`), which also covers
  swipes that start on a text box.

## [0.5.0] - 2026-09-22

Pictures, typed text that looks like GoodNotes', a real lasso, notebooks with
covers, audio, scanning and AI with your own key. None of it has been tried on
an iPad yet: this release is for exactly that.

### Added

- **A "New notebook" dialog.** The ribbon button and the create command now
  open a sheet like GoodNotes' "Create notebook": name it, choose **Notebook**
  or **Single page**, pick a cover and a paper (size, colour, orientation,
  every template, previewed as they will look) and a folder; Return in the
  title creates it. "Create notebook with last settings" still makes one in a
  single step, and the new setting "Default folder for new notebooks" chooses
  where they go.
- **Notebook covers.** Four designs — plain, label, spine and linen — in
  eight colours. The cover is the first page and the notebook's title sits on
  it as ordinary text you can edit. "Change cover" in the cover thumbnail's
  "…" menu swaps the design or colour and keeps the title readable.
- **Single pages.** A single page offers no "Add page" anywhere; "Convert to
  notebook", in the page menu or the command palette, turns it into a
  notebook when it needs more.
- **Title & Date paper**: ruled paper with printed Title and Date fields
  along the top.
- **Pictures on the page.** The toolbar's image button opens an Insert image
  menu: Photos, Take photo (on the iPad) and From vault. A picture lands on
  the page you are reading, centred in what is on screen, already selected so
  you can place it. It sits above the paper and below the ink, so you can
  write over a photo, and it shows in the page thumbnails. Photos are scaled
  to at most 2048 px and saved where your attachments setting says, so they
  stay small enough to sync. A missing picture keeps its place as a "Missing
  image" box and comes back on its own once the file syncs in.
- **A selected picture handles like GoodNotes.** With the lasso, tap a
  picture: square corners resize it, round handles mid-edge stretch it one
  way, and the knob below rotates it (snapping square near a quarter turn).
  Above it floats Crop | Cut · Duplicate · Delete · "…"; the "…" menu adds
  Front, Back, Copy, Paste, Lock image and Crop image. Each change is one Undo
  step.
- **Crop a picture without touching the file.** Drag the frame's corners or
  edges, or move the frame, then tap Done. Reset brings back the whole
  picture.
- **Cut, Copy and Paste** between pages and notebooks, from the bar or with
  Cmd/Ctrl+C, X and V. Hold the lasso on empty paper to paste right there. A
  copied picture also goes to the system clipboard, and a picture copied in
  another app pastes in.
- **Lock a picture** — a worksheet you write on, say — so the lasso passes
  over it; hold the lasso on it to unlock it. **Front** and **Back** reorder
  overlapping pictures; handwriting and text always stay on top.
- **A GoodNotes text bar.** With the Text tool, the options pill holds colour,
  size, font, bold / italic / underline / strikethrough, alignment (with
  justify), line spacing, box fill, text styles ("Use as default for new text
  boxes", "Reset to default") and **Pin Text tool**. While you type in a box,
  each change applies to that box as its own undo step and is remembered for
  the next box; the keyboard stays up while you tap them. Unpinned, finishing
  a box hands the page back to the tool you had before, as in GoodNotes. The
  fonts are ones every iPad, Mac and PC has, so text wraps the same everywhere.
- **A real lasso.** It is freehand by default — draw round what you want and
  lift — with Rectangular in the lasso's options. One selection can hold
  handwriting, shapes, pictures and text boxes together: drag inside its frame
  to move them all, and one undo puts everything back. Selections get
  GoodNotes' dark action bar: Duplicate, Delete, and "…" for more, including
  recolouring selected ink.
- **Lasso options.** Tap the lasso again for its options: Rectangular or
  Freehand, and switches for Handwriting, Images, Shapes, Arrows and Text
  boxes. Turn Images off to lasso writing on top of a photo without picking up
  the photo.
- **Eraser filters.** The eraser can erase only highlighter, or only pen ink.
  It never erases pictures or text boxes.
- **Stars snap.** Draw a five-point star — as an outline, or in one stroke as
  a pentagram — and hold, or draw it with the Shape tool: it becomes a clean,
  even star the size and angle you drew.
- **Arrows the Apple Notes way.** Draw a straight line, go back a little way
  along it, and hold: it becomes a clean arrow pointing the way you drew. Go
  back a clear distance (at least about 40 px); a short flick at the end of a
  line still leaves a line.
- **More Shape tool shapes**: a star, and GoodNotes' two connectors — a line
  and an arrow you drag from start to end. Tap any of them to drop a
  default-size one.
- **Tables.** Pick Table in the Shape tool, tap a size up to 8 × 8, and drag
  one out on the page, or tap to place a default one. A table is ordinary ink:
  write in it, erase or move its lines, and one undo takes it all back.
- **An AI menu** (the sparkles button), with your own key: transcribe this
  page or the whole notebook, ask about a page or the notebook, generate an
  image, and transcribe a recording. Anything your setup cannot do is shown
  greyed out, with the reason.
- **Ask AI** about your pages, keep asking follow-ups, and copy an answer or
  put it on the page as a text box.
- **Generate an image** with an OpenAI, Google or OpenRouter key — also from
  the image menu. The picture is saved as an attachment and placed on the
  page. Claude users can pick a separate service for images.
- **Scan a document.** "Scan document" in the image menu (or the command
  "Scan document into this notebook") takes a photo of a page. The page is
  found automatically where it can be; otherwise drag the four corners, with a
  magnifier under your finger. It is straightened, cleaned up in Colour,
  Greyscale or Black & white, and lands as a new page after the one you are
  on. "Next page" scans several in one go; one Undo takes the whole scan back.
  On a single page, a photo scan is placed on that page instead.
- **Apple's own scanner, one tap away.** In the Files app, "Scan Documents"
  saves a PDF; "Scanned PDF from Files" in the image menu adds its pages after
  the current one, ready to write on.
- **Record audio while you write.** Tap the mic to record; the recording is
  saved next to the note and listed under the ⌄ beside the mic. Undo takes it
  off the note but never deletes the file. **Recording stops when the iPad
  locks or you leave Obsidian** — a plugin cannot keep the microphone in the
  background — so keep the screen on while recording.
- **Tap your writing to hear it.** Play a recording, then tap any ink written
  during it, on any page, to hear it from five seconds before you wrote it.
- **Transcribe a recording** with an OpenAI or Google key. The transcript is a
  note of its own beside the audio, with the audio embedded and a link back to
  the notebook.
- **Every stroke now remembers when it was written**, which is what replay
  uses.

### Changed

- **Transcription works per page.** Each page gets its own "Page N" heading in
  the text layer, so search lands on the right page; unchanged pages are
  skipped, and a long run can be stopped with a tap. The "Recognize
  handwriting" command now covers the whole notebook.
- **API keys live in Obsidian's keychain** instead of in plain text in your
  vault's plugin data, and your existing keys move there automatically.
  Settings show only whether a key is set, with Replace and Remove. (Needs
  Obsidian 1.11.4; older versions keep the old storage and say so.)
- **Text boxes have their own colour**; new boxes take the Text tool's colour,
  not the pen's. Boxes written before 0.5 now show in the default Sans at 1.25
  line spacing, the same on every device.
- Tapping beside a box you are typing in finishes it; writing with the pen
  finishes typing too.
- Thumbnails show text as it is on the page: font, weight, alignment, line
  spacing, fill and lines.
- New notebooks take their size from the page-size list, so the old "Paper
  width" setting no longer affects them.
- The credit to InkedMark, which GoodObsidian was originally based on, is now
  a short line in the README; its copyright notice stays in LICENSE.

### Fixed

- **Moving a text box puts the keyboard away.** Dragging a box by its handle
  used to leave the iPad keyboard over the page; it now ends editing, and the
  page no longer jumps while the keyboard slides down.
- Clearing one page no longer deletes every page's transcription.
- Undoing a picture's insertion can no longer take away a different picture
  that happens to share its id, and elements saved without an id get one that
  no other element on the page has.

## [0.4.1] - 2026-09-22

### Changed

- **A page opens whole.** The default zoom now shows the entire page,
  centred on the desk, the way GoodNotes opens one; that is also the new
  zoom floor, so pinching out always ends with the whole page in view. On an
  iPad in landscape, 0.4.0 opened at fit-to-width, which showed only the top
  third of a page and could not be zoomed out further.

### Fixed

- **Zooming out quickly no longer drops frames.** While a pinch was in
  flight the renderer kept rasterising tiles at the zoom it was leaving —
  up to 6 ms a frame of work that the settle then threw away — and drew
  dozens of them minified. Mid-zoom it now draws the page's stand-in once
  when that is the closer match, and makes no new tiles until the zoom
  settles. The stand-in is sharper too (1024 px on its long side, was 512).
- **The zoom no longer freezes and snaps after a pinch.** A pinch usually
  ends with one finger still moving, so a fling and the zoom's spring-back
  ran together — except the spring was chained behind the fling and never
  advanced until it stopped, up to two seconds later, then jumped. Both now
  step every frame.

## [0.4.0] - 2026-09-22

Scrolling that moves like the iPad's own.

### Changed

- **A swipe coasts.** Let go mid-swipe and the page keeps moving and slows
  down the way it does in every iPad app, using the same deceleration rate
  as iOS; a harder flick travels further, and touching the page stops it.
  Before, the page stopped dead under the finger, so each swipe moved it
  only a few hundred pixels.
- **Edges stretch and spring back.** Pulling past the top, bottom or a side
  stretches the page a little and lets it snap back, instead of hitting a
  wall. The page can no longer be dragged off the pane.
- **One finger scrolls in any direction** when the page is wider than the
  pane, locking to vertical or horizontal when a swipe starts nearly
  straight, as iOS does. Two fingers still pinch.
- **Scrolling renders at the display's frame rate.** Pages are drawn once
  into cached tiles and scrolled as bitmaps, so a scroll frame no longer
  re-outlines every stroke on screen. The cache is bounded (48 MB, more on
  very large panes) and a tile the frame has no time for is drawn from a
  low-resolution stand-in until the next frame — never as a hole.
- **The page cannot be pinched smaller than the pane.** Pinching past
  fit-to-width (or past 8×) stretches a little and springs back on release.
- **Trackpad and mouse:** the wheel scrolls, Shift+wheel scrolls sideways,
  and Ctrl/Cmd+wheel (a trackpad pinch) zooms about the pointer.
- **Swipes that start on the page stay on the page:** they no longer open
  Obsidian's sidebars or the file-properties pane. (Needs confirming on the
  iPad; see the ledger.)
- The debug HUD now shows the frame rate, paint time, tile cache size and
  scroll velocity, for the next screen recording.

## [0.3.1] - 2026-09-22

The tool-options pill stays put.

### Changed

- **The options pill is pinned directly under the toolbar**, centred over
  the page area, and moves right with the page when the page sidebar opens —
  as in GoodNotes. It is no longer draggable: a dragged-and-remembered
  position (or a stale one) had been leaving it in the middle of the page on
  every device it had once been moved on.
- **The pill is smaller.** Its controls are 36 px instead of 44 px, with
  tighter gaps, so the pen options no longer read as a second tool bar.

## [0.3.0] - 2026-09-21

Triangles, and room for a sloppier hand.

### Added

- **Triangles snap by default.** Skewed quads, pentagons and hexagons stay
  opt-in.

### Changed

- **More wiggle room.** A second recording showed what still refused: lead-in
  ticks and tails of 20–35 px (the pen moving on after a refused hold), a
  square with one corner swung round and a bulging side, a circle with a
  spike in it. The pen-down/lift trimmer now takes up to 30 px (a quarter of
  the stroke) at a 45° turn instead of 70°, and only while the stroke has not
  closed; a rectangle or triangle may have one soft corner beside its sharp
  ones; an edge may bulge up to 11 % of its length; and the confidence floor
  is 0.65. Every stroke from both recordings is a test.
- What stays refused, on purpose: a D or a heavily bowed "sail" (its arc has
  no corner), a trapezoid, and any loop the circle fitter accepts is never
  squared up into a rect.

## [0.2.0] - 2026-09-21

GoodObsidian under its own name everywhere.

### Changed

- **No more InkedMark anywhere in the plugin.** Settings, notices, the
  "What's new" dialog, the support links, the CSS, the icon ids and the
  OpenRouter callback all say GoodObsidian; the support footer now points at
  this project's GitHub issues. The only remaining mention is the MIT
  acknowledgment (README and LICENSE), as that license requires.
- **The note format carries the new name.** New notes are written with a
  `goodobsidian: true` frontmatter flag, a `%%goodobsidian … %%` data block,
  a `<!--goodobsidian-text-->` text section and `goodobsidian` inline
  fences. Notes written by earlier versions (with the `inkedmark` names) still
  open and render; they are moved to the new names the first time they are
  saved, without touching anything else in them. Do not go back to 0.1.x
  after that: it will not recognise the migrated notes.
- The changelog now starts at 0.1.0; earlier history belongs to InkedMark.
  The upstream specification and fork notes were removed from the repository.

## [0.1.9] - 2026-09-21

The recogniser was retuned on the user's own ink, and every basic shape from
the iPad recording now snaps.

### Fixed

- **Circles, rectangles and lines drawn with the Pencil snap.** The ink in
  the iPad recording was traced out of the frames and run through the
  recogniser offline: it refused all of it, including a plain straight line.
  Every tolerance had been set from synthetic strokes, at a quarter of what a
  real hand produces — real circles deviate 6–7 % of their radius, real
  rectangles are slightly trapezoid, a quick line bows 2–3 %. The gates are
  now calibrated on those strokes (kept as a test fixture), a rectangle is
  judged by its four corners rather than by how perfect a box it is, and a
  circle is no longer refused for one pen-down notch.
- **iPadOS Scribble can no longer swallow Pencil strokes** on the page: the
  surface now cancels the underlying touch moves, which is the documented
  way to tell the system a web page owns the stroke.

### Added

- **"Copy shape diagnostics" command.** Saves the last two dozen strokes,
  the pointer stream each one arrived as, whether the hold fired and what
  the recogniser made of the stroke at the hold and at the lift, to a note
  in the vault (and to the clipboard where the platform allows it). Made for
  the iPad, where there is no console: paste the note into a bug report.

### Changed

- The confidence floor is 0.70 (was 0.75). Refusing what is not a shape is
  the fitters' structural gates' job — no non-shape in the test suite
  produces a candidate at any confidence — so the floor only sets how sloppy a
  real shape may be.
- Known limits, now written down: an octagon, and a pentagon or hexagon with
  polygon fitting off, snap to a circle; a rectangle whose corner radius is
  40 % of its short side snaps to an oval.

## [0.1.8] - 2026-09-21

Shapes now snap on real Pencil ink.

### Fixed

- **Shapes drawn with the Apple Pencil snap.** A screen recording showed
  what the tests never modelled: every real stroke starts with a small hook
  where the Pencil lands, and a closed shape runs on past where it started.
  Either one was enough to refuse a circle or a rectangle, so almost nothing
  snapped on the iPad. The recogniser now trims the hook and cuts the
  overshoot before fitting.
- The selected shape in the Shape tool is now clearly marked: the highlight
  was nearly invisible on the dark pill.

## [0.1.7] - 2026-09-21

iPad draw-and-hold, second attempt: the hold itself was being cancelled.

### Fixed

- **iPad: holding the Pencil still no longer cancels the stroke.** iPadOS
  treats a pen that stops moving as a long press and ends the stroke, which
  is the very gesture draw-and-hold asks for. The page now opts out of that,
  and a cancel of a pen that has not moved is taken as the hold it was.
- **Basic shapes only, for now.** Lines, arrows, rectangles, circles and
  ovals snap. Triangles and other polygons are off until they have been
  tuned on real Pencil ink — a square drawn on the iPad came back skewed.

### Changed

- The input debug overlay now reports what the recogniser decided for each
  stroke (kind and score, or the best refused candidate), so an iPad screen
  recording shows whether a hold fired and why a shape was refused.

## [0.1.6] - 2026-09-21

Shapes that actually snap, and a real Shape tool.

### Added

- **Shape tool.** The shapes button in the toolbar is now a tool, after
  GoodNotes: auto-shape, then square, circle, triangle, diamond and rounded
  square. Auto-shape turns whatever you draw into a clean shape when you lift
  the pen. A preset is dragged out corner to corner, or tapped to drop a
  default-size one.
- **More shapes.** Besides lines, arrows, rectangles and circles, ovals,
  triangles, diamonds and other polygons (up to six sides) now snap, with
  their sides straightened and corners made sharp.
- **Resize while holding.** Once a shape snaps, keep the pen down and move it
  to resize and rotate the shape before you let go.

### Fixed

- **Draw and hold now works.** Drawing a shape and holding the pen still at
  the end never snapped it; now it snaps while the pen is still down, as in
  GoodNotes and Apple Notes. It can be turned off in settings ("Draw and hold
  to make shapes"). Undo removes a snapped shape in one step.
- Snapped shapes no longer render with their corners cut off.
- iPad: page sidebar, add-page and template-picker buttons no longer render as
  empty grey boxes or with cut-off names.

## [0.1.5] - 2026-09-21

Page sidebar, templates, and the real iPad text-box fix.

### Added

- **Page sidebar.** The leftmost toolbar button opens a thumbnail panel. Tap a
  page to jump to it; each page's menu adds a page before or after it, changes
  its template, duplicates, moves or deletes it — all undoable.
- **Page templates, after GoodNotes.** Adding a page opens a small sheet
  (before / after / last page, your current and recent templates), and "More
  from templates…" opens the full picker: page size, paper colour, orientation,
  and every template, including planners, to-do lists, ledgers, music staves
  and guitar tab.

### Fixed

- iPad: the screen no longer goes black while you type in a text box. Obsidian
  shrinks its window to make room for the keyboard, and the page was being
  squeezed to zero height. While you edit a text box the keyboard now covers
  the lower part of the page instead, as in GoodNotes, and the box is kept
  above the keyboard.

### Changed

- The **Input debug overlay** also shows the keyboard height and Obsidian's
  window height.

## [0.1.4] - 2026-09-21

iPad text-box fix release.

### Fixed

- iPad: typing in a text box no longer turns the screen black or throws the
  view somewhere else. iPadOS was zooming into the text box because its font
  was under 16px; the box now keeps a 16px font internally and is scaled to
  size, so it looks the same but no longer triggers the zoom.
- The page is redrawn whenever the keyboard opens or closes, so it can no
  longer be left unpainted behind the keyboard.

### Changed

- The **Input debug overlay** now also shows zoom, keyboard viewport, scroll
  positions and canvas size, to diagnose iPad-only view problems from a
  screenshot.

## [0.1.3] - 2026-09-21

Eraser and text-box release.

### Added

- **A real eraser.** The new **Standard** mode rubs out only the ink it passes
  over, splitting strokes where it cuts them. **Whole stroke** mode — the old
  behaviour — is one tap away in the eraser's menu.
- **Eraser sizes.** Small, medium and large. The size is on the page, so zooming
  in erases finer detail, and a circle shows the eraser's footprint while you
  erase. Mode and size are remembered between sessions.
- **Sizable text boxes.** With the Text tool, drag a rectangle to size a new box
  (a tap still makes a default one). Handles move and resize a box, and both
  can be undone.

### Changed

- Text boxes are transparent, showing an outline and handles only while you
  edit them. Empty boxes disappear when you leave them.

### Fixed

- iPad: focusing a text box no longer scrolls the page away from under the
  keyboard.

## [0.1.2] - 2026-09-20

Small iPad-focused writing-tool release.

### Added

- **Page text boxes.** Select the Text tool, tap a page, and type. Text boxes
  are positioned in page space, persist with the note, and their insertion can
  be undone.

### Changed

- **A quieter pen panel.** The active pen now shows one compact control, with
  Fountain, Ball, and Brush pens in its menu; the main panel has three useful
  quick colours and essential widths.
- Tapping an already-selected tool hides its options while keeping that tool
  selected, leaving the page clear for writing.

### Known issues

- Text boxes currently provide plain text only. Formatting, resizing, moving,
  and list controls remain future work.

## [0.1.1] - 2026-09-20

Second test build. Eight bug fixes, a real mobile-compatibility fix, and the
test suite more than doubled.

### Fixed

- **`minAppVersion` was wrong, and it mattered.** The plugin calls
  `App.loadLocalStorage` / `App.saveLocalStorage`, which need Obsidian
  **1.8.7**, while the manifest claimed 1.7.2 — so 0.1.0 would have misbehaved
  for anyone on 1.7.2 through 1.8.6. The manifest now states what the code
  actually requires.
- **Three bugs that lost or corrupted ink**, including `AddPage`'s undo
  resolving a page by first-matching id and deleting the wrong page, plus five
  more found by the same test pass.
- `ToolbarCallbacks` declared its 28 callbacks as method signatures, so reading
  one produced an unbound reference that loses `this`; they are now
  function-typed properties.
- The offscreen PDF raster canvas now uses Obsidian's global `createEl` rather
  than `document.createElement`.

### Changed

- Test suite 221 -> 551 tests, coverage 55% -> 98%.
- Removed upstream's `docs/` website and the Pages workflow that published it,
  and rewrote `SECURITY.md`, which still pointed vulnerability reports at
  upstream's address. `SPECIFICATION.md` is kept but marked as upstream history.

### Known issues

- Still pre-release. See `TASKS.md` for what is in flight.

## [0.1.0] - 2026-09-20

First release, for on-device testing via BRAT. Built on InkedMark 1.3.4
(MIT, (c) Pascal Crausaz); see the acknowledgment in README.md.

### Added

- **Paginated notebooks.** Fixed-geometry pages instead of an infinite canvas,
  so a note renders identically on an iPad, a phone and a laptop. Strokes are
  stored in page space and scaled at render time.
- **Paper backdrops.** Blank, lined, grid and dot rulings, plus PDF pages as a
  backdrop for annotating lecture slides.
- **Shape snapping.** Hold at the end of a stroke to snap it to a line,
  rectangle, circle or arrow.
- **Images** on the page, with move/scale/rotate.

### Known issues

- Pre-release quality: expect rough edges. See `TASKS.md` for what is in flight.
- `npm run lint:review` (the stricter review lint) reports 19 pre-existing
  findings inherited from upstream; they do not affect the built plugin.

Versions before 0.1.0 belong to InkedMark, the project GoodObsidian grew out of.
