"""Optional Meetivox offline transcription. Standard library only; no downloads or uploads."""
import argparse
import pathlib
import shutil
import subprocess
import sys
import tempfile
import uuid
from datetime import datetime


def executable(value, label):
    found = shutil.which(str(value))
    path = pathlib.Path(found or value).expanduser().resolve()
    if not path.is_file():
        raise ValueError(f'{label} not found. Select an installed executable; nothing is downloaded automatically.')
    return str(path)


def transcribe(source, model, whisper='whisper-cli', ffmpeg='ffmpeg', output=None, language='auto'):
    source = pathlib.Path(source).expanduser().resolve()
    model = pathlib.Path(model).expanduser().resolve()
    if not source.is_file() or source.stat().st_size == 0:
        raise ValueError('Choose an existing, non-empty recording file.')
    if not model.is_file() or model.stat().st_size == 0:
        raise ValueError('Choose an existing whisper.cpp GGML model file. Use a multilingual model for Hindi/English.')
    if not (language == 'auto' or language.isalpha() and 2 <= len(language) <= 3):
        raise ValueError('Language must be auto or a two/three-letter language code.')
    whisper = executable(whisper, 'whisper-cli')
    ffmpeg = executable(ffmpeg, 'FFmpeg')
    parent = pathlib.Path(output).expanduser().resolve() if output else source.parent
    parent.mkdir(parents=True, exist_ok=True)
    # Unique folder, with no overwrite of existing transcripts or source media.
    result = parent / ('meetivox-transcript-' + datetime.now().strftime('%Y%m%d-%H%M%S') + '-' + uuid.uuid4().hex[:8])
    result.mkdir()
    try:
        with tempfile.TemporaryDirectory(prefix='meetivox-audio-') as temporary:
            wav = pathlib.Path(temporary) / 'audio.wav'
            subprocess.run([ffmpeg, '-nostdin', '-hide_banner', '-loglevel', 'error', '-n', '-protocol_whitelist', 'file,pipe', '-i', str(source), '-map', '0:a:0', '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', str(wav)], check=True)
            prefix = result / 'transcript'
            subprocess.run([whisper, '-m', str(model), '-f', str(wav), '-l', language, '-otxt', '-osrt', '-of', str(prefix)], check=True)
            expected = [result / 'transcript.txt', result / 'transcript.srt']
            if not all(path.is_file() for path in expected):
                raise ValueError('Transcription exited without TXT/SRT outputs. Check your whisper.cpp version and model.')
        (result / 'README.txt').write_text('Generated locally with whisper.cpp. Review for transcription errors. Speaker labels and AI summaries are not generated.\n', encoding='utf-8')
        return result
    except BaseException:
        (result / 'INCOMPLETE.txt').write_text('Processing did not finish. Any partial files are not a completed transcript. The source recording was preserved.\n', encoding='utf-8')
        raise


def gui_options():
    import tkinter as tk
    from tkinter import filedialog
    root = tk.Tk()
    root.withdraw()
    try:
        source = filedialog.askopenfilename(title='Choose downloaded recording')
        if not source:
            return None
        whisper = filedialog.askopenfilename(title='Choose whisper-cli executable')
        if not whisper:
            return None
        model = filedialog.askopenfilename(title='Choose local whisper.cpp GGML model', filetypes=[('GGML model', '*.bin'), ('All files', '*')])
        if not model:
            return None
        ffmpeg = shutil.which('ffmpeg') or filedialog.askopenfilename(title='Choose FFmpeg executable')
        if not ffmpeg:
            return None
        output = filedialog.askdirectory(title='Choose output folder')
        if not output:
            return None
        return dict(source=source, model=model, whisper=whisper, ffmpeg=ffmpeg, output=output, language='auto')
    finally:
        root.destroy()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', nargs='?')
    parser.add_argument('--model')
    parser.add_argument('--whisper', default='whisper-cli')
    parser.add_argument('--ffmpeg', default='ffmpeg')
    parser.add_argument('--output')
    parser.add_argument('--language', default='auto')
    parser.add_argument('--gui', action='store_true', help='Select existing files through native dialogs')
    args = parser.parse_args()
    try:
        if args.gui:
            options = gui_options()
            if options is None:
                print('Cancelled. No transcription started.')
                return 0
        else:
            if not args.source or not args.model:
                parser.error('source and --model are required, or use --gui')
            options = vars(args).copy()
            options.pop('gui')
        print('Processing locally. No cloud requests. Keep this terminal open; Ctrl+C cancels.')
        result = transcribe(**options)
        print('Transcript and subtitles saved to:', result)
        return 0
    except KeyboardInterrupt:
        print('Cancelled. Source recording was preserved.', file=sys.stderr)
        return 130
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        print('Transcription did not finish:', error, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
