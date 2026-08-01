import path from 'path';
import { createOfflineBundle, OFFLINE_COMPONENTS } from '../../domains/external-source/bundle.js';
import { getCurrentVersion } from '../../platform/version/version.js';
import { t, type TranslationKey } from './i18n.js';
import type { CommandExecutionResult } from './command-result.js';

export type BundleOfflineOptions = {
  components?: string[];
  json?: boolean;
  version?: string;
};

export async function bundleOfflineCommand(
  outDir: string,
  options: BundleOfflineOptions = {},
): Promise<CommandExecutionResult> {
  const lang = options.json ? 'en' : 'en';
  const unknown = (options.components ?? []).filter(
    (name) => !(OFFLINE_COMPONENTS as readonly string[]).includes(name),
  );
  if (unknown.length > 0) {
    throw new Error(
      `Unknown offline component(s): ${unknown.join(', ')}. Valid components: ${OFFLINE_COMPONENTS.join(', ')}`,
    );
  }
  const components = options.components?.length
    ? (options.components as (typeof OFFLINE_COMPONENTS)[number][])
    : undefined;
  const result = await createOfflineBundle(path.resolve(outDir), {
    components,
    version: options.version ?? getCurrentVersion(),
  });
  if (options.json) {
    console.log(JSON.stringify({ path: result.path, manifest: result.manifest }, null, 2));
  } else {
    console.log(`\n  ${t(lang, 'bundleOfflineTitle')} ${result.manifest.components.join(', ')}`);
    console.log(`  ${t(lang, 'bundleOfflineCreated')} ${result.path}`);
    console.log(`  ${t(lang, 'bundleOfflineManifest')}: ${result.manifest.builtAt}\n`);
  }
  return { status: 'complete' };
}
