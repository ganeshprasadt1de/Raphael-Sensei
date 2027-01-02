# Raphael Sensei

Raphael Sensei translates Japanese manga into English on Windows. It keeps a separate library for each series.

## Translate a browser tab

Download the Windows ZIP and your browser extension from [GitHub Releases](https://github.com/ganeshprasadt1de/Raphael-Sensei/releases/latest). Use the signed XPI for Firefox. The Firefox ZIP is for temporary testing. Extract the Chrome ZIP for Chrome or Brave.

Chrome and Brave use the extension included in the Windows update. Keep Developer mode on. The app checks standard unpacked folders when it starts. For a custom location, choose **Settings** then **Extension folder** once. Select the folder containing the loaded manifest.json.

For the first upgrade from an older build, open the extension once after the desktop update. Later builds check every minute. Activation waits until you turn off **Translate tab** in all tabs and end any manual pairing session. Auto connect pairs again on this computer. Keep the same browser profile and folder to retain settings and reading history.

1. In Chrome, open `chrome://extensions`, enable **Developer mode** and choose **Load unpacked**. Select the extracted Chrome folder. In desktop Firefox, open `about:debugging#/runtime/this-firefox`. Choose **Load Temporary Add-on** and select `manifest.json` from the extracted Firefox folder. Firefox removes temporary extensions on restart.
2. On the same computer, open Raphael Sensei 1.0.1 or later. In Chrome or Brave, enable **Settings** then **Auto connect on this computer**. Skip to step 4. The app listens only on 127.0.0.1 port 47836 for local browser translation.

   For another device, use the same trusted WiFi. Open **Phone** in the Windows app. Select **Auto connect extensions when the app starts** and choose **Start sharing**. Copy the full link and keep it private.
3. Open **Settings** in the extension. Paste the link into **Phone link** and choose **Connect**. Allow access to the laptop address. Pair again if the network address changes. **Stop sharing** removes saved pairing on the laptop.
4. Open a manga page. Check the series name in **Reader** and turn on **Translate tab**. If the site stores images on another host, approve that host in the popup. Use **Alt+R** to compare the original. Turn off the switch to remove the overlay.

The extension sends detected chapter images and canvases to your paired computer. Visible pages go first. It can select other large images, so enable it only on reader tabs you trust. AniList receives the series title when web search is enabled.

Open **Extension library** in Windows. **Last read** follows the latest chapter you finished or revisited. **Furthest read** keeps the highest chapter you finished. Scroll to the end to record a new chapter. Use **Resume** to return to a saved page. You can turn off reading history in the extension settings.

Translation continues when you switch tabs. Turn off **Keep translating in background tabs** in extension Settings to save resources.

Enable **Translate two chapters ahead** in extension Settings to prepare upcoming chapters after the current one. The reader follows chapter links on the same site. Pages that appear only after scrolling or running site scripts may require opening the chapter first.

Refreshing the same tab reuses cached translations when site access is available. The tab keeps the current chapter and up to two upcoming chapters. Leaving the chapter drops its old pages. Choose **Clear cache** to remove cached images.

Instant keeps selected dialogue on the computer running Raphael Sensei for seven days after the last read. Cached page requests renew that period. It checks earlier numbered chapters for consistent name spellings. Private tabs skip this archive. Clear cache removes browser images only.

Instant and Fast can use the larger local text model for dialogue. This can take longer. It requires the Quality text model, automatic GPU layers, and parallel OCR with at least 8 GiB available in the GPU budget.

Instant translates speech and narration. It uses nearby pixels to fill removed lettering. This can blur detailed backgrounds. Fast and Quality include optional sound effects. Quality adds visual review. New pages take longer while models load. **Laptop resources** adjusts browser jobs. Blank fields use the desktop settings.

On phones and tablets, open the sharing link and choose **Translate a page** to upload a single image and compare it with the original.

## Upgrade on Windows

For private releases, sign in to GitHub with repository access. Download the Windows ZIP from [Releases](https://github.com/ganeshprasadt1de/Raphael-Sensei/releases/latest) and follow the manual steps below. Keep your existing installation folder. Models, books, settings, translations and cached context stay in place.

For public releases, choose **Check for updates** in the library. The app checks GitHub for newer Windows releases, including betas. Finish queued work and stop phone sharing before installing. Choose **Yes** to download, verify and restart. Choose **No** to keep your current version.

Beta 6 and earlier versions need one manual upgrade to get the update button. Use the complete Windows ZIP.

1. Close Raphael Sensei. Back up your `books`, `Manga` and `settings.json` if present.
2. Open the folder containing `desktop.mjs`, `models` and `books`. Older installations may keep these in `MangaLocal`.
3. Extract the latest Windows ZIP into that folder. Replace matching application files. The ZIP keeps defaults in `settings.default.json` so your settings and library stay intact.
4. Open `Raphael-Sensei.exe` inside the updated folder. A working Beta 6 installation can launch straight away. Use `01_Setup.cmd` for missing or damaged components. Choose the modes you already have. Setup verifies existing files before downloading anything missing.
5. Select a series. Choose **Output folder** to build chapter images from existing translations. Your reading history, edits and individual pages stay in `books`. Use **Input folder** for new chapters.

## Install on Windows

Setup requires Windows x64, .NET Framework 4.8, PowerShell, `curl.exe`, `tar.exe` and an internet connection. Allow 3 GB for setup and the runtime, plus space for models and books.

1. Download the Windows ZIP from [Releases](https://github.com/ganeshprasadt1de/Raphael-Sensei/releases).
2. Right click the ZIP and choose **Extract All**. Choose a writable folder such as `C:\Raphael-Sensei`.
3. Open the extracted folder. Double click `01_Setup.cmd`. Choose a mode and wait for setup to finish.
4. Open `Raphael-Sensei.exe`. Keep it with the application files, runtime and models. For quick access, right click the EXE and select **Show more options > Send to > Desktop (create shortcut)**.

| Choice | Mode | Model download | Use |
| --- | --- | ---: | --- |
| 1 | Both | About 14.74 GB | Switch modes in the app |
| 2 | Quality | About 13.29 GB | Translate and review each page visually |
| 3 | Fast | About 2.22 GB | Produce a first draft |

Setup installs Node.js 24.24.0 and the packages in `package-lock.json`. It checks installed packages and model hashes first. The summary shows the total size and the remaining download. Quality can add 656.13 MB for NVIDIA support. Run setup again if a download stops.

### Install from Git

```powershell
git clone https://github.com/ganeshprasadt1de/Raphael-Sensei.git
Set-Location Raphael-Sensei
.\01_Setup.cmd
```

## CPU and graphics settings

Open **Settings** in the library. Under **Performance**, CPU threads, GPU memory and NVIDIA GPU usage each default to 75%. Choose 1% to 100% and select **Save**. Changes apply to the next translation. **Restore defaults** resets both tabs. Select **Cancel** to discard changes.

Quality can use an Intel NPU for character portraits. Install the optional OpenVINO runtime and save your performance settings. When the computer is idle, open **Settings**, choose **Test five pages** and select five different manga images with characters. The test runs locally and can take several minutes.

Automatic mode uses the NPU only when both trials beat the fastest standard run by more than 3%. Each page must also appear at least as soon. The images, text, portrait positions and speaker assignments must match. Otherwise the app keeps its standard CPU and GPU settings. Instant and Fast use the standard path.

Clear **Automatically use the NPU when Quality is faster** to reserve it for other tasks. Repeat the test after changing the hardware, drivers, models or performance settings. The app saves the comparison in `runtime\portrait-plan.json` and the compiled model in `runtime\npu\cache`.

1. Install Quality and Python 3.12 for Windows x64.
2. Open PowerShell in the app folder. Run these commands to install the optional runtime.

   ```powershell
   py -3.12 -m venv runtime\npu
   .\runtime\npu\Scripts\python.exe -m pip install openvino==2026.5.1 numpy==2.5.5
   ```

3. Open **Settings** and choose **Performance**. The option becomes available when OpenVINO detects an Intel NPU.
4. Select the option and choose **Save**. Start a new Quality job.

The app checks your hardware at startup and before translation. It rounds the CPU thread count down, with at least one thread. The GPU memory budget guides model loading. The usage target spaces out new work when NVIDIA reports high activity. Individual tasks can exceed the target. At 100%, the app skips usage checks.

**Parallel tasks** sets the free memory needed to run work together. Artwork repair requires 6 GiB of free RAM by default. Fast translation also checks that limit and looks for 6,000 MiB within the GPU budget. Quality translation checks for 12,000 MiB of free GPU memory. Lower limits can increase memory pressure. The app also checks thread capacity and driver support.

## Library artwork

Choose **New series** while a chapter translates. Select the series, mode and lettering. Choose **Add to queue** to import chapters. The app translates them one at a time. Open **Queue** to see what is waiting.

Choose **Ascending** or **Descending** to reverse the chapter order. New translations show the time spent processing each chapter. Choose **Dark** or **Light** at the top to change the theme. Click **Activity** to view the translation log.

To use your own artwork, put JPEG files named `portrait1.jpg`, `portrait2.jpg` and so on in the `art` folder. Restart the app. Use the arrows to switch between portraits.

## Your first chapter

1. Choose **Fast** or **Quality**. Click **Import and translate** or drop files into the window. Choose files from one series at a time.
2. Check the suggested series. Windows reads ComicInfo.xml when available and otherwise uses the archive name. When idle, it can translate a Japanese title with an installed model. Choose an existing series or edit the suggestion before clicking **Translate**. For individual images, you can also use **New series**.
3. Give each archive a distinct name such as Chapter 1.1.zip. Number its pages in reading order. To correct a series title or a chapter number, select the chapter and click **Edit names** when the queue is idle. Enter the decimal point explicitly. The app preserves numbers like 423 unless the archive supplies a different number or you correct it.
4. Watch the messages at the bottom. Keep the app open until it finishes. Choose any series and open a saved chapter while you wait. Click **Activity** for progress. If it stops, check the last message. Earlier files in a batch may already have been copied.
5. Under **Translated chapters**, double click a chapter or select it and click **Read**. For the next chapter, select the same series and repeat from step 2.

### Other ways to add pages

- Choose **Input folder** to open the selected series in File Explorer. Copy archives directly into this folder. Return to the app and click **Translate pending**. The app extracts archives in the top level of the input folder.
- For separate pages, use numbered JPEG, PNG or WebP images. You can place each chapter in its own folder under `input`. The reader groups these under **Loose pages**. Each source subfolder gets a separate image in Output. Use one ZIP or CBZ per chapter for separate chapter entries.
- Use an unencrypted ZIP or CBZ. For other formats, extract the images first. The built in importer accepts up to 700 MB per archive and 1,500 images. Each image must be at most 64 MiB. The total image size must stay within 1.8 GB.
- If the destination already contains a different file with the same name, the desktop importer stops. Rename the incoming file before retrying. Keep translated files in the output folder.
- **Translate pending** checks the series history. It can retry pages where visual review failed. Identical source images share a page identity, even in different chapters. **Refresh** scans the library for changes.

### Sound effects

To check titles and character names online, open **Settings**. Select **Search AniList for covers, titles and names** and save. This option starts off. Both modes send only the series title to AniList. The library downloads available series covers in the background. Click **Refresh** to check existing series. If the title has no clear match, the library keeps the first page. The computer and phone use the same local cover. Chapter thumbnails still show the first page. The search runs alongside translation. It applies to pages still being processed when results arrive.

Raphael Sensei checks English, romaji and Japanese titles, including alternative names listed by AniList. A match must identify one series. Results stay on this device. Beta 13 checks earlier searches that found no match. It uses confirmed names from earlier pages to keep spellings consistent. Right click a series and choose **Refresh context** to update its names and cover. Your translated pages stay unchanged. A long title can omit its subtitle when the search returns one match. It uses the English title when the Japanese title fills a text block. It checks close spelling variants against the Japanese character name. On title pages, it can separate creator credits from a chapter heading when the names and layout agree. Your corrections and glossary take priority. Open **Activity** to check the search result. Each series stores matches in `.cache/series-search.json`. You can also enable search for one run with `--web-search` in `main.mjs`.

Open **Settings** and clear **Translate sound effects** to keep detected sounds in Japanese. Select **Save** before importing a chapter. The setting starts on and applies to new translations in both Fast and Quality. Saved pages keep their existing lettering.

### Choose lettering

**Manga lettering** uses narrow, upright capitals for dialogue and captions. **Classic lettering** restores the original style. Select a style beside **Input folder** before translating. The app saves the choice in `settings.json` when you start a translation. It applies to new pages across all series.

To change one text box, open the page's HTML editor. Select the box and choose **Manga** or **Classic** under **Lettering**. Use **Text style** for emphasis, italics or effects. Click **Save corrections to series**.

Existing pages keep their saved appearance. Back up your series before using option **7** in the command menu to regenerate all pages. This also runs translation again.

### Read and export

Click the left or right edge to turn a page. Click the center to hide or show the controls. Open **View** to switch to right to left reading. Use **Next** and **Previous** or the arrow keys to turn pages. Press Escape or choose **Library** to return. The app remembers your last page in each series.

| Control | Action |
| --- | --- |
| Mouse wheel | Zoom around the pointer. Hold Shift to scroll vertically. |
| Drag | Slide sideways and hold to see both pages. Release to turn or drag back to cancel. Drag an enlarged page to pan. |
| **View** then **Fit width** | Fill the window width and start at the top. |
| Double click | Zoom at the pointer or return to the full page. |
| **Continuous** | Scroll through saved chapters in the same translation mode. |
| **Reset** or **0** | Fit the current page. Continuous mode returns to the width of the window. |
| Home and End | Jump to the first or last page of the current chapter. |
| Page Up and Page Down | Move backward or forward across pages and chapters. |
| **Refresh** or **F5** | Load new pages and edits while you read. Keep your current page and position. |

Click **Output folder** to find one tall PNG per chapter and mode. Pages run from top to bottom at their original size. The app centers narrower pages on white. Open the reader to see pages while a chapter is still translating. Some image viewers limit the height of a PNG.

To make a CBZ, close the desktop app. Run `02_Library.cmd`, type the series number and press Enter. Check the mode shown at the top. Enter **9**. The file appears in the working folder `books\<id>\output`. This includes all available pages for that series and mode, including matching edits. For one chapter, copy only its PNGs to a separate folder. Select them in order, create a ZIP and change its extension to `.cbz`. Turn on **View > Show > File name extensions** in File Explorer first.

### Where files are stored

Open **Input folder** or **Output folder**. Press Alt + Up to see both folders for the selected series.

```
Manga\
  Series title\
    Input\
      Chapter 1.cbz
    Output\
      Chapter 1 (Quality).png
```

The app moves existing source archives and loose pages into Input when you open a series folder or translate. Open **Output folder** to build missing images from existing pages and apply saved edits. Keep both Manga and books in your backup. The file shelf.txt inside each working folder identifies the matching series in Manga.

| Location | Contents |
| --- | --- |
| `books` | All series in this installation. Back up this folder. |
| `settings.json` | Default mode, hardware settings and translation options. |
| `models` | Downloaded model files shared by all series. |
| `runtime` and `node_modules` | Tools and libraries needed to run the app. |
| `lib` and `fonts` | Application code, dictionary and lettering fonts. |

Each folder inside `books` can contain the following items. Some appear only after you use a feature.

| Item | What it holds |
| --- | --- |
| `input` | Extracted pages used for translation. |
| `output` | Translated PNGs, HTML page editors, JSON page details and exported CBZs. |
| `output\edited` | Edited PNGs that take priority in the reader and CBZ export. |
| `corrections` | Saved changes for individual source pages. |
| `series.json` | Series title, notes, glossary, approved dialogue and sound effects. |
| `cast.json` | Optional character names. |
| `history.json` | Remembered pages, dialogue and scene information. This also helps decide which pages to skip. |
| `context.json` and `suggestions.json` | Automatic summaries, relationships and suggested terms. These can contain mistakes. |
| `reading.txt` | The last page you closed in this series. |
| `.cache` | Intermediate results that can be rebuilt. |
| `join` | Optional screenshot pieces for one page. |

### Correct a page or a name

1. Open `books\<id>\output`. Open the HTML file with the same base name as the PNG in Edge or Chrome. Click **Show original** to compare the Japanese page.
2. Select a text box. Edit the dialogue, move the box or change the type size. Use **Undo** if needed.
3. Click **Save corrections to series**. If the browser asks for a folder, choose the series folder containing `series.json`. Check the confirmation message. If the browser downloads a file ending in `.corrections.json`, move it into that series' `corrections` folder. Keep its exact filename.
4. **Save editable copy** keeps an HTML snapshot. **Export PNG** downloads an image. Check your browser's download location. If the editor saved corrections without an edited PNG, use option **7** below to apply them to the exports.
5. For a recurring name, run `02_Library.cmd`. Choose the series, then **5** and **1**. Enter the Japanese name followed by the approved English spelling. The same menu accepts notes, exact lines and sound effects. Existing PNGs keep their old text until rebuilt.

### Remove, restore or move files

Finish queued translations and stop phone sharing. Close any editors and watch windows.

* Right click a translated chapter and choose **Delete chapter**. This removes the selected translation and its edits. If another mode uses the same chapter, the app keeps its source. Deleting the last version also removes matching imports from the library.
* Right click a series cover or title and choose **Delete series**. This removes all its chapters, series data and everything in its Input and Output folders.

Check the name and files in the confirmation. **Yes permanently deletes them and skips the Recycle Bin.** Choose **No** to cancel. Separate copies outside the library stay in place.

For manual file changes, close the app first and keep a backup.

| Goal | Steps |
| --- | --- |
| Remove a series from the list | Move its entire folder out of `books`. Move it back under the original name to restore it. Move the matching folder in Manga separately. |
| Hide a translated chapter | Move its chapter image out of Manga and its matching page PNGs out of `output`. Move the matching HTML, JSON and edited PNGs too if you no longer want those copies. Use the chapter name and archive code in the filenames to identify the group. Existing CBZs still contain the pages. |
| Stop a chapter from returning on rebuild | Move the archive out of Input and the matching extracted folder out of `books\<id>\input`. For loose images, move the relevant images or chapter folder. Leaving the archive allows the app to extract it again. |
| Remove a chapter from future story context | Make a new series and import only the chapters you want, in order. Copy over only the notes or glossary entries you still want. Verify the new series before removing the old one. Deleting pictures or running option **7** alone can leave old history entries. |
| Recover a missing output | Restore it from backup. If the source is still present, use option **7** to rebuild the series. **Translate pending** may skip the page because its history remains. |
| Undo a saved edit | Back up the page first. Move the matching PNG out of `output\edited`. To stop applying the correction on future runs, move the matching correction file out of `corrections` too. Match the page ID in the output JSON to the correction filename. Rebuild if the base PNG already contains the change. |
| Forget the reading position | Remove `reading.txt` from that series. |
| Free temporary space | Remove only the series' `.cache` folder while the app is closed. Later runs may take longer. You can also remove exported CBZs. The reader uses the PNG files. |
| Move to another computer | Copy Manga, books and any separate downloads. Install the app on the new computer. Close it and restore both folders. Avoid overwriting existing series. |
| Remove the application | Back up Manga, books and any separate exports. Close the app. Remove the installation folder and any separate launcher or shortcut. Avoid deleting a parent folder that contains other work. |

If you used Delete in File Explorer, check the Recycle Bin for a missing file. Large folders and some drives can bypass it.

## Read and send chapters from a phone or tablet

1. Connect both devices to the same trusted home WiFi. Open Raphael Sensei on Windows. Create a series if needed.
2. Choose **Phone** at the top of the library. Select the home network adapter and choose **Start sharing**. If Windows asks, allow access on private networks only.
3. Scan the QR code with the phone camera or open the copied link. Keep the computer awake and the app running.
4. Tap a cover, pick a chapter and choose **Read chapter**. Swipe to turn pages. Pinch or double tap to zoom. Drag to pan. Tap the center to toggle controls. Hold a finger on the page to open **View**. Open **View** for **Continuous**, **Reset** and the theme. Tap **Refresh** to see new pages.
5. For uploads, open **Import and translate** and check the suggested series name. Choose ZIP, CBZ, JPEG, PNG or WebP files. Select **Fast** or **Quality**, then **Send and translate**. The computer processes one upload at a time. Check **Activity** on Windows if a job fails.
6. Choose **Sharing** and **Stop sharing** when finished. Closing the pairing window keeps sharing active. Stopping sharing disconnects readers and discards waiting uploads. Let jobs finish first.

The link grants access to the whole translated library and uploads. HTTP traffic is unencrypted. Keep the link private. Each session has a new link. If the phone cannot connect, check the selected adapter and avoid guest WiFi that isolates devices.

### Local API

Use the address before `/#` as the base URL. Send the part after `#` in the header `Authorization: Bearer TOKEN`. Use the session link shown in **Phone**.

| Request | Result |
| --- | --- |
| `GET /api/library` | Series IDs, titles, chapters and ordered page IDs. |
| `GET /api/page/ID` | Translated PNG. An edited copy takes priority. |
| `POST /api/translate?book=ID&mode=fast&name=chapter.cbz` | Send raw file bytes with Content-Length. Encode each query value. Choose `fast` or `quality`. A successful upload returns HTTP 202 and a job ID. |
| `GET /api/jobs` | The last 30 uploads in this session and their status. |

The upload limit is 700 MB per archive or 64 MiB per image. The queue holds six waiting files up to 1.4 GB combined. Retry later if the server returns HTTP 429.

## Command menu and troubleshooting

Open `02_Library.cmd` for the extra controls. Use one translation session at a time. Type a series number and press Enter. At the library screen, **N** creates a series and **Q** quits.

| Key in a series | Action |
| --- | --- |
| **1**, **2**, **3** | Open input, translate pending pages or open output. |
| **4** | Watch the input folder for new files. Press Ctrl+C to stop watching. |
| **5** | Manage terms, notes, approved dialogue and sound effects. |
| **6** | Switch between installed modes for this menu session. The desktop uses the profile in `settings.json`. |
| **7** | Reprocess all input pages in order. Back up the series first. Enter **Y** to confirm. Matching exports can be replaced. Use this after adding earlier chapters. |
| **8** | Join screenshot pieces of one page. Put only those pieces in `join`, numbered from top to bottom. |
| **9** | Export the current mode as a CBZ. |
| **C** | Display automatic summaries and relationships. |
| **B**, **Q** | Go back to the library or quit. |

If the library looks empty, check that you opened the right installation and series. Click **Refresh**. If setup is missing, open the folder containing `01_Setup.cmd` and run it. If the window is missing after setup, run `Build.cmd`. If a page looks wrong, compare it with the original before relying on the translation. A completed run can still contain errors.


## Dependencies

The app uses `adm-zip` for archives and `@napi-rs/canvas` for images and lettering. It runs models through `onnxruntime-node`, `node-llama-cpp` and llama.cpp. Setup downloads the weights separately.

Index Translate drafts the English. Quality mode uses Qwen3 VL to check the draft against the page. Quality uses Magi to match visible characters to dialogue. Fast reuses those matches when the same pages have already run in Quality. On new pages, Fast uses the dialogue to identify speakers. Fast replaces familiar sounds when the reading is clear. Quality compares crops at several sizes and angles. It looks for detached strokes and voicing marks before repairing the background. The reviewer checks the English lettering against the source. Uncertain effects can stay in Japanese. LaMa estimates what was behind the original lettering. Names, speakers, implied subjects and artwork can still be wrong. Check important passages against the original.

The desktop app processes one chapter at a time. Open a chapter as soon as its first page appears. Choose **Refresh** in the reader to load later pages.

Quality reads the chapter and prepares drafts before visual review. It can split long chapters when memory or disk space runs low. Fast can read the next page while it translates the current one. Both modes save pages in order. The app chooses how much work to overlap based on the computer.

Setup can install a CUDA runtime for supported NVIDIA drivers. The Vulkan reviewer is also available. If the computer feels slow, set `overlapDraft`, `overlapTracking` and `overlapRepair` to `false` in `settings.json`. Restart the app after editing the file.

## Data and licenses

Check the [Magi model terms](https://huggingface.co/ragavsachdeva/magi) and [ONNX conversion terms](https://huggingface.co/masoniis/magi-onnx) before use. The fonts include their licenses in `fonts`.

The dictionary in `lib/lexicon.json` contains selected glosses from [JMdict Simplified](https://github.com/scriptin/jmdict-simplified/releases/tag/3.6.2%2B20261221203755). The build script filters the glosses and groups them by reading. The dictionary data is © Electronic Dictionary Research and Development Group and is available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See the [JMdict license](https://www.edrdg.org/edrdg/licence.html).
