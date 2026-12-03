import { LogoMark, ClaudeMark, OpenAIMark } from '../../components/Logo';
import { providerName } from './agentIdentity';
import { BrandIcon } from '@lixbon/icons/brands';

/** Logo real del proveedor (Claude, Codex con el de OpenAI, Lixbon); quien no tenga logo, su inicial.
    Con `working`, cada uno con su animación: Lixbon el rombo de luces (`mode`), Claude Code su
    asterisco que late y Codex el nudo de OpenAI girando despacio. */
export function ProviderMark({ provider, size = 12, working = false, mode }) {
  if (provider === 'claude') return <ClaudeMark size={size} className={working ? 'claudemark--live' : ''} />;
  if (provider === 'codex' || provider === 'openai') return <OpenAIMark size={size} className={working ? 'codexmark--live' : ''} />;
  if (isLixbon(provider)) return <LogoMark size={size} working={working} mode={mode} />;
  return (
    <span className="providermark" style={{ width: size, height: size, fontSize: Math.max(8, size - 4) }} aria-hidden="true">
      {providerName(provider).charAt(0).toUpperCase()}
    </span>
  );
}

/** El agente de Lixbon (en el chat, la CLI o como coordinador). */
export const isLixbon = (provider) => !provider || provider === 'lixbon' || provider === 'lixbon-cli' || provider === 'coordinador';
