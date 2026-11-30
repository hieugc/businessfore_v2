import { normalizeCallableType } from './feature-registry.ts';
import type { CallableScope } from './feature-registry.ts';

export interface ExtensionSlotDescriptor {
  slotId: string;
  featureId: string;
  serviceKey: string;
  interfaceType: string;
  inputType: string;
  outputType: string;
  lifetime: CallableScope;
  required: boolean;
  exclusive?: boolean;
}

export interface ExtensionRegistration<TInput = unknown, TOutput = unknown> {
  implementationId: string;
  serviceKey: string;
  interfaceType: string;
  inputType: string;
  outputType: string;
  lifetime: CallableScope;
  ownership: 'custom-owned' | 'generated';
  validate?: (input: TInput, context: ExtensionInvocationContext) => Promise<ExtensionRuleFailure | null> | ExtensionRuleFailure | null;
  handler: (input: TInput, context: ExtensionInvocationContext) => Promise<TOutput> | TOutput;
}

export interface ExtensionBinding<TInput = unknown, TOutput = unknown> {
  slot: ExtensionSlotDescriptor;
  registration: ExtensionRegistration<TInput, TOutput>;
}

export interface ExtensionInvocationContext {
  requestId: string;
  workspaceId: string;
  actorId: string;
  signal?: AbortSignal;
}

export interface ExtensionRuleFailure {
  code: string;
  message: string;
  field?: string;
}

export interface ExtensionBindingDiagnostic {
  code:
    | 'DUPLICATE_EXCLUSIVE_EXTENSION'
    | 'MISSING_REQUIRED_EXTENSION'
    | 'EXTENSION_SIGNATURE_MISMATCH'
    | 'EXTENSION_LIFETIME_MISMATCH';
  slotId: string;
  serviceKey: string;
  message: string;
}

export class ExtensionBindingError extends Error {
  readonly code: string;
  readonly slotId: string;

  constructor(code: string, slotId: string, message: string) {
    super(message);
    this.name = 'ExtensionBindingError';
    this.code = code;
    this.slotId = slotId;
  }
}

export class ExtensionValidationError extends Error {
  readonly failure: ExtensionRuleFailure;

  constructor(failure: ExtensionRuleFailure) {
    super(`${failure.code}: ${failure.message}`);
    this.name = 'ExtensionValidationError';
    this.failure = failure;
  }
}

const LIFETIME_RANK: Record<CallableScope, number> = {
  Singleton: 0,
  Scoped: 1,
  Transient: 2,
};

export const ExtensionBindingValidator = {
  tryResolve<TInput = unknown, TOutput = unknown>(
    slot: ExtensionSlotDescriptor,
    registrations: ReadonlyArray<ExtensionRegistration<TInput, TOutput>>
  ): { binding: ExtensionBinding<TInput, TOutput> | null; diagnostics: ExtensionBindingDiagnostic[] } {
    const diagnostics: ExtensionBindingDiagnostic[] = [];
    const byKey = registrations.filter(
      (r) => r.serviceKey === slot.serviceKey || r.interfaceType === slot.interfaceType
    );

    if (byKey.length === 0) {
      if (slot.required) {
        diagnostics.push({
          code: 'MISSING_REQUIRED_EXTENSION',
          slotId: slot.slotId,
          serviceKey: slot.serviceKey,
          message: `Required extension slot '${slot.slotId}' (${slot.serviceKey}) has no registered implementation.`,
        });
      }
      return { binding: null, diagnostics };
    }

    const exclusive = slot.exclusive !== false;
    if (exclusive && byKey.length > 1) {
      diagnostics.push({
        code: 'DUPLICATE_EXCLUSIVE_EXTENSION',
        slotId: slot.slotId,
        serviceKey: slot.serviceKey,
        message: `Exclusive extension slot '${slot.slotId}' received ${byKey.length} registrations (${byKey.map((b) => b.implementationId).join(', ')}); exactly one implementation is allowed.`,
      });
      return { binding: null, diagnostics };
    }

    const candidate = byKey[0];
    const expectedIn = normalizeCallableType(slot.inputType);
    const actualIn = normalizeCallableType(candidate.inputType);
    const expectedOut = normalizeCallableType(slot.outputType);
    const actualOut = normalizeCallableType(candidate.outputType);

    if (
      candidate.interfaceType !== slot.interfaceType ||
      (expectedIn !== 'object' && actualIn !== 'object' && expectedIn !== actualIn) ||
      (expectedOut !== 'object' && actualOut !== 'object' && expectedOut !== actualOut)
    ) {
      diagnostics.push({
        code: 'EXTENSION_SIGNATURE_MISMATCH',
        slotId: slot.slotId,
        serviceKey: slot.serviceKey,
        message: `Registration '${candidate.implementationId}' signature (${candidate.interfaceType}<${candidate.inputType}, ${candidate.outputType}>) does not match slot '${slot.slotId}' (${slot.interfaceType}<${slot.inputType}, ${slot.outputType}>).`,
      });
    }

    if (LIFETIME_RANK[slot.lifetime] < LIFETIME_RANK[candidate.lifetime] && candidate.lifetime === 'Scoped') {
      diagnostics.push({
        code: 'EXTENSION_LIFETIME_MISMATCH',
        slotId: slot.slotId,
        serviceKey: slot.serviceKey,
        message: `Slot '${slot.slotId}' (${slot.lifetime}) cannot bind Scoped implementation '${candidate.implementationId}'.`,
      });
    }

    if (diagnostics.length > 0) {
      return { binding: null, diagnostics };
    }

    return {
      binding: { slot, registration: candidate },
      diagnostics: [],
    };
  },

  resolve<TInput = unknown, TOutput = unknown>(
    slot: ExtensionSlotDescriptor,
    registrations: ReadonlyArray<ExtensionRegistration<TInput, TOutput>>
  ): ExtensionBinding<TInput, TOutput> {
    const { binding, diagnostics } = ExtensionBindingValidator.tryResolve(slot, registrations);
    if (!binding || diagnostics.length > 0) {
      const first = diagnostics[0] ?? {
        code: 'MISSING_REQUIRED_EXTENSION',
        slotId: slot.slotId,
        message: `Could not bind extension slot '${slot.slotId}'.`,
      };
      throw new ExtensionBindingError(first.code, first.slotId, first.message);
    }
    return binding;
  },
};

export async function invokeExtensionAsync<TInput, TOutput>(
  binding: ExtensionBinding<TInput, TOutput>,
  input: TInput,
  context: ExtensionInvocationContext,
  extraValidator?: (input: TInput, ctx: ExtensionInvocationContext) => Promise<ExtensionRuleFailure | null> | ExtensionRuleFailure | null
): Promise<TOutput> {
  if (context.signal?.aborted) {
    throw new DOMException('Extension invocation aborted', 'AbortError');
  }

  if (binding.registration.validate) {
    const failure = await binding.registration.validate(input, context);
    if (failure) {
      throw new ExtensionValidationError(failure);
    }
  }

  if (extraValidator) {
    const failure = await extraValidator(input, context);
    if (failure) {
      throw new ExtensionValidationError(failure);
    }
  }

  if (context.signal?.aborted) {
    throw new DOMException('Extension invocation aborted before handler execution', 'AbortError');
  }

  return await binding.registration.handler(input, context);
}
