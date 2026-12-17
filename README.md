# RatLab Editor

[Open RatLab Editor](https://hulibarri.github.io/RatLab-Editor/)

Choose one or more original recordings. The Pinehurst preset trims pauses of at least 0.30 seconds to 0.10 seconds and preserves shorter beats. Custom keeps the sensitivity, pause and padding controls. Reorder clips, check each transcript with Edit words, then choose Make clip. Play the result before saving a new MP4.

English captions are enabled by default. The first use loads about 55 MB of speech files from this site. The speech model and video processing run in the browser. The editor never sends the video, sound or transcript to a server. Keep the tab open while it works. Long videos and high resolution can exhaust browser memory. Try 720p in Settings if necessary.

Captions appear in green one word at a time. You can adjust timing per clip or enter text manually for approximate timing. An optional white title appears at the beginning. Both are rendered into the video. Turn captions off if they are already present in your recording. Review names, numbers and any words around cuts before sharing.

## Local development

Serve this directory with a static web server on localhost or HTTPS. The page uses WebCodecs. No build step or API key is required. Run the timing tests with Node using node tests.mjs.

## Credits

The MediaBunny library and the optional AAC encoder use the Mozilla Public License 2.0. The AAC helper uses FFmpeg under the LGPL. See lib for license texts. The helper is from @mediabunny/aac-encoder 1.66.8 with its import path set to the existing local Mediabunny module. Source is at https://github.com/Vanilagy/mediabunny/tree/v1.66.8/packages/aac-encoder.

See asr/NOTICE.txt for the speech model and runtime licenses. Archivo, Inter, Montserrat Black Italic and Anton are distributed under the SIL Open Font License. The font licenses are in lib.
