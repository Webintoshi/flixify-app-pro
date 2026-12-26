"""Bundle both sets of TV components only in the remote-navigation fixture."""
from pathlib import Path
import subprocess
import sys

revision = subprocess.check_output(
    ['git', 'rev-parse', '--verify', sys.argv[1] + '^{commit}'], text=True).strip()
print("UI comparison reference:", revision)


def replace(path, old, new):
    file = Path(path)
    text = file.read_text()
    if text.count(old) != 1:
        raise ValueError(f"Unexpected QA hook in {path}")
    file.write_text(text.replace(old, new))


for name in ('TvHome', 'TvLive', 'PlayerGuide'):
    old = subprocess.check_output(
        ['git', 'show', f'{revision}:clients/expo-tv/src/{name}.jsx'])
    Path(f'src/Before{name}.jsx').write_bytes(old)
    source = 'src/Player.jsx' if name == 'PlayerGuide' else 'src/Browse.jsx'
    names = 'PlayerGuide, {LiveInfo}' if name == 'PlayerGuide' else name
    binding = '{default: PlayerGuide, LiveInfo}' if name == 'PlayerGuide' else '{default: ' + name + '}'
    replace(source, f"import {names} from './{name}';",
            f"const {binding} = globalThis.qaPreviousUI ? require('./Before{name}') : require('./{name}');")

# Select the UI on a cold process start, outside the measured interval.
replace('index.js', "  const App = require('./src/App').default;", """
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    fetch('http://10.0.2.2:18788/tv-variant.json?boot=' + Date.now())
      .then(response => response.json()).then(({variant}) => {
        if (variant !== 'current' && variant !== 'previous') throw Error('Unexpected TV benchmark variant');
        globalThis.qaPreviousUI = variant === 'previous';
        console.info('TV variant ' + variant);
        setReady(true);
      });
  }, []);
  if (!ready) return null;
  const App = require('./src/App').default;""")
replace('src/browseControls.jsx', 'hasTVPreferredFocus={!!preferred && !disabled} onFocus={onFocus}',
        """hasTVPreferredFocus={!!preferred && !disabled} onFocus={event => {
      if (/^(Kanal )?(TRT 1|Kanal D|Star TV|ATV)$/.test(label)) console.info('TV focus ' + label);
      onFocus?.(event);
    }}""")
