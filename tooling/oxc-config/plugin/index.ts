import { definePlugin } from 'vite-plus/lint/plugins';

import architectureRules from './architecture-rules.ts';
import definitionRules from './definition-rules.ts';
import factoryRules from './factory-rules.ts';
import observabilityRules from './observability-rules.ts';
import persistenceRules from './persistence-rules.ts';
import activityHarness from './rules/activity-harness.ts';
import aiReadiness from './rules/ai-readiness.ts';
import assertionBoundary from './rules/assertion-boundary.ts';
import browserBoundary from './rules/browser-boundary.ts';
import buildArtifactOwnership from './rules/build-artifact-ownership.ts';
import cleanupHarness from './rules/cleanup-harness.ts';
import contextIdentity from './rules/context-identity.ts';
import databaseOwnership from './rules/database-ownership.ts';
import decodePersistedJson from './rules/decode-persisted-json.ts';
import definitionGenerators from './rules/definition-generators.ts';
import dictationBoundary from './rules/dictation-boundary.ts';
import drizzleBoundary from './rules/drizzle-boundary.ts';
import effectAbortSignal from './rules/effect-abort-signal.ts';
import effectBoundedConcurrency from './rules/effect-bounded-concurrency.ts';
import effectBoundedRetries from './rules/effect-bounded-retries.ts';
import effectFunctionHarness from './rules/effect-function-harness.ts';
import effectNoDiscarded from './rules/effect-no-discarded.ts';
import effectNoNativeTimers from './rules/effect-no-native-timers.ts';
import effectNoOrDie from './rules/effect-no-or-die.ts';
import effectNoSwallowedFailures from './rules/effect-no-swallowed-failures.ts';
import effectNoThrow from './rules/effect-no-throw.ts';
import effectRuntimeBoundary from './rules/effect-runtime-boundary.ts';
import effectScopedFibers from './rules/effect-scoped-fibers.ts';
import effectTryPromise from './rules/effect-try-promise.ts';
import featureOrchestration from './rules/feature-orchestration.ts';
import featurePreviewBoundary from './rules/feature-preview-boundary.ts';
import harnessBoundary from './rules/harness-boundary.ts';
import iconAliases from './rules/icon-aliases.ts';
import integrationTestEnvironment from './rules/integration-test-environment.ts';
import lintRuleDescription from './rules/lint-rule-description.ts';
import metricCardinality from './rules/metric-cardinality.ts';
import nativeClock from './rules/native-clock.ts';
import noDeepRelativeImports from './rules/no-deep-relative-imports.ts';
import noErrorMessageMatching from './rules/no-error-message-matching.ts';
import noLossyIds from './rules/no-lossy-ids.ts';
import noNonNullQueryResults from './rules/no-non-null-query-results.ts';
import noServiceLayerProvision from './rules/no-service-layer-provision.ts';
import packageBoundary from './rules/package-boundary.ts';
import packageRootExports from './rules/package-root-exports.ts';
import parameterizedSql from './rules/parameterized-sql.ts';
import preserveErrorCause from './rules/preserve-error-cause.ts';
import serverFileDescription from './rules/server-file-description.ts';
import serverNoMocks from './rules/server-no-mocks.ts';
import serviceAccess from './rules/service-access.ts';
import serviceDefinition from './rules/service-definition.ts';
import sharedErrorState from './rules/shared-error-state.ts';
import sharedLoading from './rules/shared-loading.ts';
import sharedUiPatterns from './rules/shared-ui-patterns.ts';
import sharedUiVariants from './rules/shared-ui-variants.ts';
import synchronousTransactions from './rules/synchronous-transactions.ts';
import testClassification from './rules/test-classification.ts';
import testGuardAssertions from './rules/test-guard-assertions.ts';
import testInfrastructure from './rules/test-infrastructure.ts';
import themeRule from './rules/theme-colors.ts';
import transactionNoIo from './rules/transaction-no-io.ts';
import validatedMutation from './rules/validated-mutation.ts';
import webBoundaries from './rules/web-boundaries.ts';
import webE2eHarness from './rules/web-e2e-harness.ts';
import webPageContract from './rules/web-page-contract.ts';
import webPresentationPurity from './rules/web-presentation-purity.ts';
import webPresentation from './rules/web-presentation.ts';
import webQueryContract from './rules/web-query-contract.ts';
import webRouterLoaders from './rules/web-router-loaders.ts';
import webRouterNavigation from './rules/web-router-navigation.ts';

export default definePlugin({
  meta: { name: 'study' },
  rules: {
    'test-infrastructure': testInfrastructure,
    'effect-function-harness': effectFunctionHarness,
    'service-access': serviceAccess,
    'no-service-layer-provision': noServiceLayerProvision,
    'validated-mutation': validatedMutation,
    'cleanup-harness': cleanupHarness,
    'build-artifact-ownership': buildArtifactOwnership,
    'activity-harness': activityHarness,
    'definition-generators': definitionGenerators,
    'assertion-boundary': assertionBoundary,
    'test-guard-assertions': testGuardAssertions,
    'test-classification': testClassification,
    'web-e2e-harness': webE2eHarness,
    'shared-loading': sharedLoading,
    'shared-error-state': sharedErrorState,
    'feature-orchestration': featureOrchestration,
    'native-clock': nativeClock,
    'metric-cardinality': metricCardinality,
    'context-identity': contextIdentity,
    'service-definition': serviceDefinition,
    'harness-boundary': harnessBoundary,
    ...architectureRules,
    ...definitionRules,
    ...factoryRules,
    ...observabilityRules,
    ...persistenceRules,
    'icon-aliases': iconAliases,
    'drizzle-boundary': drizzleBoundary,
    'effect-scoped-fibers': effectScopedFibers,
    'effect-no-native-timers': effectNoNativeTimers,
    'effect-bounded-concurrency': effectBoundedConcurrency,
    'effect-bounded-retries': effectBoundedRetries,
    'effect-abort-signal': effectAbortSignal,

    'effect-no-discarded': effectNoDiscarded,
    'effect-runtime-boundary': effectRuntimeBoundary,
    'effect-try-promise': effectTryPromise,
    'effect-no-throw': effectNoThrow,
    'effect-no-or-die': effectNoOrDie,
    'effect-no-swallowed-failures': effectNoSwallowedFailures,
    'no-lossy-ids': noLossyIds,
    'decode-persisted-json': decodePersistedJson,
    'parameterized-sql': parameterizedSql,
    'no-non-null-query-results': noNonNullQueryResults,
    'synchronous-transactions': synchronousTransactions,
    'transaction-no-io': transactionNoIo,
    'no-error-message-matching': noErrorMessageMatching,
    'preserve-error-cause': preserveErrorCause,

    'server-file-description': serverFileDescription,
    'lint-rule-description': lintRuleDescription,
    'server-no-mocks': serverNoMocks,
    'database-ownership': databaseOwnership,
    'browser-boundary': browserBoundary,
    'package-boundary': packageBoundary,
    'package-root-exports': packageRootExports,
    'ai-readiness': aiReadiness,
    'feature-preview-boundary': featurePreviewBoundary,
    'integration-test-environment': integrationTestEnvironment,
    'no-deep-relative-imports': noDeepRelativeImports,
    'theme-colors': themeRule,
    'shared-ui-variants': sharedUiVariants,
    'shared-ui-patterns': sharedUiPatterns,
    'web-boundaries': webBoundaries,
    'dictation-boundary': dictationBoundary,
    'web-page-contract': webPageContract,
    'web-presentation-purity': webPresentationPurity,
    'web-query-contract': webQueryContract,
    'web-router-loaders': webRouterLoaders,
    'web-router-navigation': webRouterNavigation,
    'web-presentation': webPresentation
  }
});
