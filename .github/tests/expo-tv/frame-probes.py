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
    binding = '{default: ' + name + '}'
    # The old LiveInfo assumes absolute coordinates in the previous player.
    # Only swap the guide being measured, not the new player's info row.
    keep = "import {LiveInfo} from './PlayerGuide';" if name == "PlayerGuide" else ""
    replace(source, f"import {names} from './{name}';", keep)
    hook = "  const {width} = useWindowDimensions();" if name == "PlayerGuide" else "  const railWidth = 58;"
    replace(source, hook,
            f"  const {binding} = qaPreviousUI ? require('./Before{name}') : require('./{name}');\n" + hook)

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
replace('src/Browse.jsx', '<Player key={playing.live', '<Player qaPreviousUI={qaPreviousUI} key={playing.live')
replace('src/Player.jsx', 'export default function Player({', 'export default function Player({qaPreviousUI,')
replace('src/browseControls.jsx', 'hasTVPreferredFocus={!!preferred && !disabled} onFocus={onFocus}',
        """hasTVPreferredFocus={!!preferred && !disabled} onFocus={event => {
      if (/^(Kanal )?(TRT 1|Kanal D|Star TV|ATV)$/.test(label)) console.info('TV focus ' + label);
      onFocus?.(event);
    }}""")
