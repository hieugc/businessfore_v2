import type { FeatureDef, FeatureParamDef } from './contracts.ts';

export type CallableKind = 'feature' | 'method' | 'query' | 'action' | 'command' | 'crud';
export type CallableSideEffect = 'none' | 'read' | 'write' | 'external';
export type CallableScope = 'Scoped' | 'Transient' | 'Singleton';

export interface CallableParamDescriptor {
  name: string;
  typeRef: string;
  normalizedType: string;
  required: boolean;
  collection: boolean;
}

export interface CallableMethodDeclaration {
  id: string;
  name: string;
  version?: string;
  kind?: CallableKind;
  entityId?: string;
  implementation?: 'generated' | 'custom';
  input?: FeatureParamDef[];
  outputType?: string;
  isAsync?: boolean;
  sideEffect?: CallableSideEffect;
  scope?: CallableScope;
  handlerKey?: string;
}

export interface CallableDescriptor {
  readonly id: string;
  readonly name: string;
  readonly kind: CallableKind;
  readonly input: ReadonlyArray<CallableParamDescriptor>;
  readonly outputType: string;
  readonly normalizedOutputType: string;
  readonly isAsync: boolean;
  readonly sideEffect: CallableSideEffect;
  readonly scope: CallableScope;
  readonly handlerKey: string;
  readonly version: string;
  readonly implementation: 'generated' | 'custom';
  readonly entityId?: string;
}

export interface ExpectedCallableSignature {
  version?: string;
  callerScope?: CallableScope;
  requireAsync?: boolean;
  outputType?: string;
  params?: ReadonlyArray<{ name: string; typeRef: string; required?: boolean; collection?: boolean }>;
  sourcePath?: string;
}

export interface CallableResolutionIssue {
  code:
    | 'CALLABLE_NOT_FOUND'
    | 'CALLABLE_VERSION_NOT_FOUND'
    | 'SIGNATURE_PARAM_MISSING'
    | 'SIGNATURE_TYPE_MISMATCH'
    | 'SIGNATURE_OUTPUT_MISMATCH'
    | 'AWAITABILITY_MISMATCH'
    | 'LIFETIME_SCOPE_VIOLATION';
  path: string;
  message: string;
}

const SCOPE_ORDER: Record<CallableScope, number> = {
  Singleton: 0,
  Scoped: 1,
  Transient: 2,
};

export function normalizeCallableType(raw: string | undefined): string {
  const cleaned = String(raw ?? 'object').trim();
  if (!cleaned) return 'object';
  const lower = cleaned.toLowerCase();
  if (lower === 'guid' || lower === 'uuid') return 'uuid';
  if (lower === 'int32' || lower === 'int') return 'int';
  if (lower === 'int64' || lower === 'long') return 'long';
  if (lower === 'boolean' || lower === 'bool') return 'bool';
  if (lower === 'datetimeoffset' || lower === 'datetime' || lower === 'timestamp') return 'datetime';
  if (lower === 'dateonly' || lower === 'date') return 'date';
  if (lower === 'decimal' || lower === 'number' || lower === 'double' || lower === 'float') return 'decimal';
  if (lower === 'string' || lower === 'text') return 'string';
  if (lower === 'void' || lower === 'unit') return 'void';
  return cleaned;
}

function inferSideEffect(feat: FeatureDef): CallableSideEffect {
  const kind = feat.kind ?? 'action';
  const stepsText = (feat.steps ?? []).join(' ').toLowerCase();
  if (stepsText.includes('external') || stepsText.includes('http') || stepsText.includes('webhook')) {
    return 'external';
  }
  if (kind === 'query') return 'read';
  if (kind === 'command' || kind === 'action' || kind === 'crud') {
    if (feat.api?.method?.toUpperCase() === 'GET') return 'read';
    return 'write';
  }
  return feat.entityId ? 'write' : 'none';
}

function inferScope(sideEffect: CallableSideEffect, entityId?: string): CallableScope {
  if (sideEffect === 'none' && !entityId) return 'Singleton';
  return 'Scoped';
}

export class FeatureRegistryError extends Error {
  readonly code: string;
  readonly path: string;

  constructor(code: string, path: string, message: string) {
    super(message);
    this.name = 'FeatureRegistryError';
    this.code = code;
    this.path = path;
  }
}

export class FeatureMethodRegistry {
  private readonly byKey: ReadonlyMap<string, CallableDescriptor>;
  private readonly byId: ReadonlyMap<string, ReadonlyArray<CallableDescriptor>>;

  private constructor(
    byKey: Map<string, CallableDescriptor>,
    byId: Map<string, CallableDescriptor[]>
  ) {
    this.byKey = byKey;
    const frozenById = new Map<string, ReadonlyArray<CallableDescriptor>>();
    for (const [id, list] of byId.entries()) {
      list.sort((a, b) => a.version.localeCompare(b.version));
      frozenById.set(id, Object.freeze([...list]));
    }
    this.byId = frozenById;
    Object.freeze(this);
  }

  static Build(
    features: ReadonlyArray<FeatureDef> = [],
    methods: ReadonlyArray<CallableMethodDeclaration> = []
  ): FeatureMethodRegistry {
    const byKey = new Map<string, CallableDescriptor>();
    const byId = new Map<string, CallableDescriptor[]>();

    const register = (descriptor: CallableDescriptor, sourcePath: string) => {
      const compositeKey = `${descriptor.id}@${descriptor.version}`;
      if (byKey.has(compositeKey)) {
        throw new FeatureRegistryError(
          'DUPLICATE_CALLABLE_VERSION',
          sourcePath,
          `Duplicate callable '${descriptor.id}' version '${descriptor.version}'.`
        );
      }
      if (!descriptor.id || !descriptor.id.trim()) {
        throw new FeatureRegistryError('INVALID_CALLABLE_ID', sourcePath, 'Callable id is required.');
      }
      const seenParams = new Set<string>();
      for (const p of descriptor.input) {
        if (!p.name || !p.name.trim()) {
          throw new FeatureRegistryError(
            'INVALID_PARAM_NAME',
            `${sourcePath}.input`,
            `Callable '${descriptor.id}' declares an unnamed parameter.`
          );
        }
        const pLower = p.name.toLowerCase();
        if (seenParams.has(pLower)) {
          throw new FeatureRegistryError(
            'DUPLICATE_PARAM_NAME',
            `${sourcePath}.input.${p.name}`,
            `Callable '${descriptor.id}' has duplicate parameter '${p.name}'.`
          );
        }
        seenParams.add(pLower);
      }

      const frozenDescriptor: CallableDescriptor = Object.freeze({
        ...descriptor,
        input: Object.freeze(descriptor.input.map((p) => Object.freeze({ ...p }))),
      });
      byKey.set(compositeKey, frozenDescriptor);
      const list = byId.get(descriptor.id) ?? [];
      list.push(frozenDescriptor);
      byId.set(descriptor.id, list);
    };

    features.forEach((feat, idx) => {
      const sideEffect = inferSideEffect(feat);
      const scope = inferScope(sideEffect, feat.entityId);
      const outputType = feat.output?.typeRef || (feat.kind === 'query' ? feat.entityId || 'object' : 'Result');
      const impl: 'generated' | 'custom' = feat.implementation === 'custom' ? 'custom' : 'generated';
      const version = '1.0.0';
      const descriptor: CallableDescriptor = {
        id: feat.id,
        name: feat.name,
        kind: (feat.kind ?? 'feature') as CallableKind,
        input: (feat.input ?? []).map((p) => ({
          name: p.name,
          typeRef: p.typeRef,
          normalizedType: normalizeCallableType(p.typeRef),
          required: p.required,
          collection: Boolean(p.collection),
        })),
        outputType,
        normalizedOutputType: normalizeCallableType(outputType),
        isAsync: true,
        sideEffect,
        scope,
        handlerKey: `${impl}:${feat.id}@${version}`,
        version,
        implementation: impl,
        entityId: feat.entityId,
      };
      register(descriptor, `features[${idx}]`);
    });

    methods.forEach((m, idx) => {
      const sideEffect = m.sideEffect ?? (m.entityId ? 'write' : 'none');
      const scope = m.scope ?? inferScope(sideEffect, m.entityId);
      const outputType = m.outputType || 'object';
      const impl: 'generated' | 'custom' = m.implementation === 'custom' ? 'custom' : 'generated';
      const version = m.version || '1.0.0';
      const descriptor: CallableDescriptor = {
        id: m.id,
        name: m.name,
        kind: m.kind ?? 'method',
        input: (m.input ?? []).map((p) => ({
          name: p.name,
          typeRef: p.typeRef,
          normalizedType: normalizeCallableType(p.typeRef),
          required: p.required,
          collection: Boolean(p.collection),
        })),
        outputType,
        normalizedOutputType: normalizeCallableType(outputType),
        isAsync: m.isAsync ?? sideEffect !== 'none',
        sideEffect,
        scope,
        handlerKey: m.handlerKey || `${impl}:${m.id}@${version}`,
        version,
        implementation: impl,
        entityId: m.entityId,
      };
      register(descriptor, `methods[${idx}]`);
    });

    return new FeatureMethodRegistry(byKey, byId);
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  list(): CallableDescriptor[] {
    const out: CallableDescriptor[] = [];
    for (const group of this.byId.values()) {
      out.push(...group);
    }
    return out.sort((a, b) => `${a.id}@${a.version}`.localeCompare(`${b.id}@${b.version}`));
  }

  tryResolve(
    id: string,
    expectedSignature?: ExpectedCallableSignature
  ): { descriptor: CallableDescriptor | null; issues: CallableResolutionIssue[] } {
    const sourcePath = expectedSignature?.sourcePath || `callable.${id}`;
    const candidates = this.byId.get(id);
    if (!candidates || candidates.length === 0) {
      return {
        descriptor: null,
        issues: [
          {
            code: 'CALLABLE_NOT_FOUND',
            path: sourcePath,
            message: `Callable '${id}' is not registered in FeatureMethodRegistry.`,
          },
        ],
      };
    }

    let descriptor = candidates[candidates.length - 1];
    if (expectedSignature?.version) {
      const exact = this.byKey.get(`${id}@${expectedSignature.version}`);
      if (!exact) {
        return {
          descriptor: null,
          issues: [
            {
              code: 'CALLABLE_VERSION_NOT_FOUND',
              path: sourcePath,
              message: `Callable '${id}' version '${expectedSignature.version}' was not found.`,
            },
          ],
        };
      }
      descriptor = exact;
    }

    const issues: CallableResolutionIssue[] = [];

    if (expectedSignature?.callerScope) {
      // Singleton caller cannot depend directly on Scoped callable (captive dependency).
      if (SCOPE_ORDER[expectedSignature.callerScope] < SCOPE_ORDER[descriptor.scope] && descriptor.scope === 'Scoped') {
        issues.push({
          code: 'LIFETIME_SCOPE_VIOLATION',
          path: sourcePath,
          message: `Scope mismatch at ${sourcePath}: Singleton caller cannot resolve Scoped callable '${descriptor.id}'.`,
        });
      }
    }

    if (expectedSignature?.requireAsync === false && descriptor.isAsync) {
      issues.push({
        code: 'AWAITABILITY_MISMATCH',
        path: sourcePath,
        message: `Callable '${descriptor.id}' is async and must be awaited cleanly.`,
      });
    }

    if (expectedSignature?.outputType) {
      const expectedOut = normalizeCallableType(expectedSignature.outputType);
      if (expectedOut !== 'object' && descriptor.normalizedOutputType !== 'object' && expectedOut !== descriptor.normalizedOutputType) {
        issues.push({
          code: 'SIGNATURE_OUTPUT_MISMATCH',
          path: `${sourcePath}.output`,
          message: `Callable '${descriptor.id}' returns '${descriptor.outputType}', incompatible with expected '${expectedSignature.outputType}'.`,
        });
      }
    }

    if (expectedSignature?.params) {
      const expectedByLower = new Map(expectedSignature.params.map((p) => [p.name.toLowerCase(), p]));
      for (const reqParam of descriptor.input.filter((p) => p.required)) {
        if (!expectedByLower.has(reqParam.name.toLowerCase())) {
          issues.push({
            code: 'SIGNATURE_PARAM_MISSING',
            path: `${sourcePath}.input.${reqParam.name}`,
            message: `Callable '${descriptor.id}' requires parameter '${reqParam.name}: ${reqParam.typeRef}'.`,
          });
        }
      }
      for (const supplied of expectedSignature.params) {
        const declared = descriptor.input.find((p) => p.name.toLowerCase() === supplied.name.toLowerCase());
        if (!declared) continue;
        const suppliedNorm = normalizeCallableType(supplied.typeRef);
        if (suppliedNorm !== declared.normalizedType) {
          issues.push({
            code: 'SIGNATURE_TYPE_MISMATCH',
            path: `${sourcePath}.input.${supplied.name}`,
            message: `Callable '${descriptor.id}' parameter '${declared.name}' expects '${declared.typeRef}' (${declared.normalizedType}), got '${supplied.typeRef}' (${suppliedNorm}).`,
          });
        }
      }
    }

    return {
      descriptor: issues.length === 0 ? descriptor : null,
      issues,
    };
  }

  resolve(id: string, expectedSignature?: ExpectedCallableSignature): CallableDescriptor {
    const { descriptor, issues } = this.tryResolve(id, expectedSignature);
    if (!descriptor || issues.length > 0) {
      const primary = issues[0] ?? {
        code: 'CALLABLE_NOT_FOUND',
        path: expectedSignature?.sourcePath || `callable.${id}`,
        message: `Unable to resolve callable '${id}'.`,
      };
      throw new FeatureRegistryError(primary.code, primary.path, primary.message);
    }
    return descriptor;
  }
}
