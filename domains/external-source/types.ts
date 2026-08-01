export type ExternalDependencyId = 'openspec' | 'superpowers' | 'codegraph';

export type ExternalSourceValue =
  | { kind: 'git'; url: string }
  | { kind: 'npm-registry'; registryUrl: string }
  | { kind: 'local'; path: string };

export type SourceFormKind = 'mirror-root' | 'manifest' | 'offline-package';

export type ResolvedExternalSource = {
  form: SourceFormKind;
  root: string;
  sources: Partial<Record<ExternalDependencyId, ExternalSourceValue>>;
};

export class ExternalSourceError extends Error {
  override readonly name = 'ExternalSourceError';
}
