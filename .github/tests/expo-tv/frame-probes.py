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


# Keep the native runtime, window geometry and stream identical. Swap the
# whole previous JS player so its guide, controls and progress path match.
for name in ('TvHome', 'TvLive', 'PlayerGuide', 'Player'):
    old = subprocess.check_output(
        ['git', 'show', f'{revision}:clients/expo-tv/src/{name}.jsx'], text=True)
    if name == 'Player':
        old = old.replace("from './PlayerGuide';", "from './BeforePlayerGuide';")
    Path(f'src/Before{name}.jsx').write_text(old)
    if name == 'PlayerGuide':
        continue
    names = 'Player, {initialPlayerOptions}' if name == 'Player' else name
    keep = "import {initialPlayerOptions} from './Player';" if name == 'Player' else ""
    replace('src/Browse.jsx', f"import {names} from './{name}';", keep)
    hook = "  const railWidth = 58;"
    replace('src/Browse.jsx', hook,
            f"  const {name} = (qaPreviousUI ? require('./Before{name}') : require('./{name}')).default;\n" + hook)

# Remount just the TV UI. Force-stopping the foreground TV app can hand
# focus to Google's setup wizard. The QA switch exists only in this fixture.
replace('src/Browse.jsx', "export default function Browse({source,", """
export default function Comparison(props) {
  const [round, advance] = React.useReducer(value => value + 1, 0);
  const previous = round === 1 || round === 4;
  useEffect(() => {
    console.info('TV block ' + round + (previous ? ' previous' : ' current'));
  }, [round, previous]);
  return <Browse {...props} key={round} qaPreviousUI={previous} qaAdvance={advance}/>;
}
function Browse({qaPreviousUI, qaAdvance, source,""")
replace('src/Browse.jsx', "  function navigate(next) {", """  function navigate(next) {
    if (next === 'account') return qaAdvance();""")
replace('src/browseControls.jsx', 'hasTVPreferredFocus={!!preferred && !disabled} onFocus={onFocus}',
        """hasTVPreferredFocus={!!preferred && !disabled} onFocus={event => {
      if (/^((Kanal )?(TRT 1|Kanal D|Star TV|ATV)|Duraklat|Sonraki kanal|Mini rehber|Oynatıcı ayarları)$/.test(label)) console.info('TV focus ' + label);
      onFocus?.(event);
    }}""")
