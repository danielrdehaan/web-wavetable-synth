import { ComputerKeyboard } from '../engine/ComputerKeyboard'
import { EngineProvider } from '../engine/EngineContext'
import { EngineSync } from '../engine/EngineSync'
import { SkinProvider, skinChosen } from '../sim/vital/skin'
import { VitalProvider } from '../sim/vital/store'
import '../sim/synthSim.css'
import '../sim/vital.css'
import '../sim/vital/browsers.css'
import { Manual } from './Manual'

// The manual's page (/manual/): the same store, skin and engine as the synth's own page, with the manual
// (Manual.tsx) drawing the window inside its layout. Until a theme has been chosen in this browser the synth
// follows the system's appearance (the Light and Dark skins), so the page and the synth match.

export function ManualApp() {
  const skin = new URLSearchParams(location.search).get('skin') ?? (skinChosen() ? null : 'auto')
  return (
    <EngineProvider>
      <VitalProvider>
        <SkinProvider initial={skin}>
          <Manual />
        </SkinProvider>
        <EngineSync />
        <ComputerKeyboard space={false} />
      </VitalProvider>
    </EngineProvider>
  )
}
