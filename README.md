# RatLab Editor

[Open RatLab Editor](https://hulibarri.github.io/RatLab-Editor/?v=1.6.8)

Add one or more original videos. Check names and numbers with **Edit words**, then tap **Edit video**. Tap **Done** to return to the clips and **Make clip** to export. Clips, edit history and video previews live in the current tab. Save your MP4 before closing or reloading.

**Rat Lab Auto Cut** starts on and remembers your choice in this browser. Turn it off to work from the full recordings with your manual edits. Automatic captions have their own switch. In Cut settings, Default pace shortens pauses of at least 0.30 seconds to 0.10 seconds. Custom gives you control of sensitivity, pauses and padding.

## Saving your video

Tap **Make clip**. If **Save or share** is available, tap it and choose **Save Video** on iPhone to add the MP4 to Photos. If sharing is blocked or the menu does not appear, tap **Download MP4**. Open the downloaded video in Files and choose Share, then Save Video. **Open MP4** also opens the video on its own in a new tab. All options use the same full export.

If you close the results, tap **Reopen last export** near the top of the editor. After a change, the button says **Open older MP4**. Tap **Make clip** for a new export with your latest edits.

For fixed and slow zooms, check the zoom count next to **Export** before tapping **Make clip**. The editor checks framing in up to three sampled MP4 frames against the originals. If there is too little detail to confirm a zoom, preview it before saving. Save your copy before starting another export, refreshing or closing the tab.

## Editing on the timeline

Tap a triangle for an automatic cut or a white line for a clip join, split or manual cut. Choose **Set A** or **Set B** below the waveform to put that point exactly on the cut. This also works inside Zoom, Captions and Text timing. Tap **×** to dismiss the choices without changing your marks. If a choice is dimmed, keep A at least 0.05 seconds before B. When the timeline slider has focus, Alt with the left or right arrow selects the previous or next visible cut.

Pinch the waveform or tap **+** to separate nearby markers. The magnified view can show as little as half a second. Swipe the waveform to pan, drag the cream playhead to scrub or drag the small bar below to move farther. Tap **Fit** to see the whole cut. Timeline magnification only changes your view.

1. Hold the waveform to jump to that time. Slide your finger left or right to scrub and lift to stay on that frame. You can also tap or type a time in seconds. The arrows move by 0.05 seconds. Tap **A** at the start, move to the end, then tap **B**. Tap either selected button or its red flag to clear just that point. Drag a flag to move it. **Clear** removes both. Undo and Redo restore the markers.
2. Tap **Split** to divide the timeline at the playhead. Tap a numbered part to select it. **Delete** removes the selected video, audio and caption words together. Undo and Redo also restore your A and B marks.
3. Choose **Zoom** and set the amount. Fixed zoom crops the selected part throughout. Slow zoom starts at the original framing at A and reaches your chosen magnification at B. Drag the picture to adjust the crop. Unselected footage keeps its framing. The editor never adds zooms or transitions automatically.
4. Choose **Text** to add a timed overlay. Type your words and tap one of 30 **Templates**. Scroll down for more. Drag the text in the picture to move it. Choose **Font & size** to adjust the type, or **Animation** to change the entrance. **Template** restores the original motion and **Still** turns motion off. Tap **Timing** to show the waveform and adjust A and B. Tap **Replay** to watch from the beginning of the selected range. **Apply** saves your change. Without a selection the initial text range is up to 2.5 seconds from the playhead.
5. Drag a green caption directly to move it. For a temporary position, tap **A**, open **Captions**, drag the word, move to the end and tap **B**, then **Apply**. Unset A starts an effect at the beginning. Unset B runs it to the end. Deleting video always requires both points. Without a selection a drag sets the position for the whole current cut. Tap **Captions** and **Follow chin** to restore automatic placement on a range. Only captions added by the editor can move.
6. Tap a text box and choose **Delete text**. You can also delete it from **Edits** if it overlaps another title or is outside the current frame. Open **Edits** to change the timing or remove a zoom or caption position. Manual edits follow their source frames as you cut or reorder clips. A range spanning several clips shares one edit. **Reset timeline edits** clears the manual changes, which you can restore with Undo.

If your timeline is missing the zoom controls, save the current MP4 before closing the tab. Open the current link in a separate tab and add the original clips. The editable timeline stays in its original tab.

## Playback and undo

Play, scrub or keep editing immediately after a delete. When a preview is already available the editor uses it straight away, skipping the part you removed. It assembles a new, continuous copy from the existing frames in the background. Repeated deletes use the same starting copy to avoid accumulating timing errors.

**Joined preview** means the continuous copy is ready. **Quick preview** uses the previous copy with the new cuts applied. If this is the first cut in a single recording, or the new timeline needs footage outside the previous preview, the editor plays the originals while it joins the clips. You may notice a short pause at a new cut during this time. If a phone cannot create a continuous copy it can still play the surviving ranges. The final MP4 always uses the original videos.

Undo and Redo cover the current session, including adding, removing or reordering clips, cut settings, caption text and timing, the opening title, output settings and timeline edits. An open tool has its own history. **Apply** saves its changes as one project step. A drag or a burst of typing is one step. You can also use Ctrl or Command with Z, and Shift with that shortcut for Redo. Project history keeps the last 100 steps in the current tab. Moving the playhead, changing the waveform view and playing the video do not change the edit history.

## Automatic processing

Speech only, Keep me in frame and Keep the last take start on each time. The editor looks for speech, a visible face and nearby repeated phrases in the recording or across neighboring clips. It keeps the final detected take. Different wording can fool the matcher. Turning away can hide a face, and a second person can count as a face. Turn off the relevant switch to restore footage. Turn off Keep me in frame for voiceovers. Turn off Speech only too for silent shots.

English captions are enabled by default. The first use loads about 57 MB of models and runtime files from this site. The speech model and video processing run in the browser. The editor never sends the video, sound or transcript to a server. Keep the tab open while it works. Long videos and high resolution can exhaust browser memory. Try 720p in Settings if necessary.

Captions appear in green one word at a time below the chin. The editor samples the video six times a second and follows the bottom of a detected face. During a voiceover without a visible face it uses a fixed point at 43% of frame height. The editor checks for existing green captions to avoid duplicates. Existing text is part of the image and cannot move. Use the original recording for new tracking. When rendering new captions the editor decodes and checks up to three words in the saved MP4 before offering it for download. You can adjust timing per clip or enter text manually for approximate timing. An optional white title appears at the beginning. Both are rendered into the video. Turn captions off if they are already present in your recording. Review names, numbers and any words around cuts before sharing.

New installations start with Original size and High quality. Existing size and quality preferences carry over. Tap the export dimensions above Add more videos to change them. The first retained clip sets the frame size and orientation. The editor draws the crop from the original frame before adding the captions and checks the saved dimensions. Start from camera originals to preserve detail. Increasing the output size cannot recover detail lost in a compressed copy.

## Local development

Serve this directory with a static web server on localhost or HTTPS. The page uses WebCodecs. No build step or API key is required. Run `node --test tests.mjs *.test.mjs` to check timing, playback, history, waveform interaction, captions, cuts, zooms, titles and export controls.

## Credits

The MediaBunny library and the optional AAC encoder use the Mozilla Public License 2.0. The AAC helper uses FFmpeg under the LGPL. See lib for license texts. The helper is from @mediabunny/aac-encoder 1.66.8 with its import path set to the existing local Mediabunny module. Source is at https://github.com/Vanilagy/mediabunny/tree/v1.66.8/packages/aac-encoder.

See asr/NOTICE.txt for speech and runtime licenses. The local face detector is derived from YuNet in OpenCV Zoo. See face/LICENSE.txt for the license and modifications. Archivo, Inter, Montserrat Black Italic and Anton are distributed under the SIL Open Font License. The font licenses are in lib.
