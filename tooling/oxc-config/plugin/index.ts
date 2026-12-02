import { definePlugin } from 'vite-plus/lint/plugins';

import activityHarness from './rules/activity-harness.ts';
import agentDefinition from './rules/agent-definition.ts';
import aiBoundary from './rules/ai-boundary.ts';
import aiReadiness from './rules/ai-readiness.ts';
import applicationTransactions from './rules/application-transactions.ts';
import assertionBoundary from './rules/assertion-boundary.ts';
import browserBoundary from './rules/browser-boundary.ts';
import buildArtifactOwnership from './rules/build-artifact-ownership.ts';
import cleanupHarness from './rules/cleanup-harness.ts';
import contextIdentity from './rules/context-identity.ts';
import contractSchema from './rules/contract-schema.ts';
import databaseOwnership from './rules/database-ownership.ts';
import decodePersistedJson from './rules/decode-persisted-json.ts';
import dictationBoundary from './rules/dictation-boundary.ts';
import drizzleBoundary from './rules/drizzle-boundary.ts';
import effectAbortSignal from './rules/effect-abort-signal.ts';
import effectBoundedConcurrency from './rules/effect-bounded-concurrency.ts';
import effectBoundedRetries from './rules/effect-bounded-retries.ts';
import effectLazyBoundary from './rules/effect-lazy-boundary.ts';
import effectNativeCombinators from './rules/effect-native-combinators.ts';
import effectNoDiscarded from './rules/effect-no-discarded.ts';
import effectNoNativeTimers from './rules/effect-no-native-timers.ts';
import effectNoOrDie from './rules/effect-no-or-die.ts';
import effectNoSwallowedFailures from './rules/effect-no-swallowed-failures.ts';
import effectNoThrow from './rules/effect-no-throw.ts';
import effectRuntimeBoundary from './rules/effect-runtime-boundary.ts';
import effectScopedFibers from './rules/effect-scoped-fibers.ts';
import effectTryPromise from './rules/effect-try-promise.ts';
import environmentBoundary from './rules/environment-boundary.ts';
import executedQuery from './rules/executed-query.ts';
import featureLayout from './rules/feature-layout.ts';
import featureOrchestration from './rules/feature-orchestration.ts';
import featurePersistenceBoundary from './rules/feature-persistence-boundary.ts';
import guardedMutations from './rules/guarded-mutations.ts';
import harnessBoundary from './rules/harness-boundary.ts';
import iconAliases from './rules/icon-aliases.ts';
import integrationTestEnvironment from './rules/integration-test-environment.ts';
import libraryOwnership from './rules/library-ownership.ts';
import lintRuleDescription from './rules/lint-rule-description.ts';
import metricCardinality from './rules/metric-cardinality.ts';
import moduleFactories from './rules/module-factories.ts';
import nativeClock from './rules/native-clock.ts';
import noDeepRelativeImports from './rules/no-deep-relative-imports.ts';
import noDoubleAssertion from './rules/no-double-assertion.ts';
import noErrorMessageMatching from './rules/no-error-message-matching.ts';
import noLossyIds from './rules/no-lossy-ids.ts';
import noNonNullQueryResults from './rules/no-non-null-query-results.ts';
import operationConventions from './rules/operation-conventions.ts';
import packageBoundary from './rules/package-boundary.ts';
import packageRootExports from './rules/package-root-exports.ts';
import parameterizedSql from './rules/parameterized-sql.ts';
import preserveErrorCause from './rules/preserve-error-cause.ts';
import serverFileDescription from './rules/server-file-description.ts';
import serverLayerBoundary from './rules/server-layer-boundary.ts';
import serverNoMocks from './rules/server-no-mocks.ts';
import serviceAccess from './rules/service-access.ts';
import serviceDefinition from './rules/service-definition.ts';
import sharedErrorState from './rules/shared-error-state.ts';
import sharedLoading from './rules/shared-loading.ts';
import sharedUiPatterns from './rules/shared-ui-patterns.ts';
import sharedUiVariants from './rules/shared-ui-variants.ts';
import sqlNullComparison from './rules/sql-null-comparison.ts';
import structuredLogging from './rules/structured-logging.ts';
import synchronousTransactions from './rules/synchronous-transactions.ts';
import testClassification from './rules/test-classification.ts';
import testGuardAssertions from './rules/test-guard-assertions.ts';
import testInfrastructure from './rules/test-infrastructure.ts';
import themeColors from './rules/theme-colors.ts';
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
import workflowBoundary from './rules/workflow-boundary.ts';
import workflowPersistenceBoundary from './rules/workflow-persistence-boundary.ts';

export default definePlugin({
  meta: { name: 'study' },
  rules: {
    'activity-harness': activityHarness,
    'agent-definition': agentDefinition,
    'ai-boundary': aiBoundary,
    'ai-readiness': aiReadiness,
    'application-transactions': applicationTransactions,
    'assertion-boundary': assertionBoundary,
    'browser-boundary': browserBoundary,
    'build-artifact-ownership': buildArtifactOwnership,
    'cleanup-harness': cleanupHarness,
    'context-identity': contextIdentity,
    'contract-schema': contractSchema,
    'database-ownership': databaseOwnership,
    'decode-persisted-json': decodePersistedJson,
    'dictation-boundary': dictationBoundary,
    'drizzle-boundary': drizzleBoundary,
    'effect-abort-signal': effectAbortSignal,
    'effect-bounded-concurrency': effectBoundedConcurrency,
    'effect-bounded-retries': effectBoundedRetries,
    'effect-lazy-boundary': effectLazyBoundary,
    'effect-native-combinators': effectNativeCombinators,
    'effect-no-discarded': effectNoDiscarded,
    'effect-no-native-timers': effectNoNativeTimers,
    'effect-no-or-die': effectNoOrDie,
    'effect-no-swallowed-failures': effectNoSwallowedFailures,
    'effect-no-throw': effectNoThrow,
    'effect-runtime-boundary': effectRuntimeBoundary,
    'effect-scoped-fibers': effectScopedFibers,
    'effect-try-promise': effectTryPromise,
    'environment-boundary': environmentBoundary,
    'executed-query': executedQuery,
    'feature-layout': featureLayout,
    'feature-orchestration': featureOrchestration,
    'feature-persistence-boundary': featurePersistenceBoundary,
    'guarded-mutations': guardedMutations,
    'harness-boundary': harnessBoundary,
    'icon-aliases': iconAliases,
    'integration-test-environment': integrationTestEnvironment,
    'library-ownership': libraryOwnership,
    'lint-rule-description': lintRuleDescription,
    'metric-cardinality': metricCardinality,
    'module-factories': moduleFactories,
    'native-clock': nativeClock,
    'no-deep-relative-imports': noDeepRelativeImports,
    'no-double-assertion': noDoubleAssertion,
    'no-error-message-matching': noErrorMessageMatching,
    'no-lossy-ids': noLossyIds,
    'no-non-null-query-results': noNonNullQueryResults,
    'operation-conventions': operationConventions,
    'package-boundary': packageBoundary,
    'package-root-exports': packageRootExports,
    'parameterized-sql': parameterizedSql,
    'preserve-error-cause': preserveErrorCause,
    'server-file-description': serverFileDescription,
    'server-layer-boundary': serverLayerBoundary,
    'server-no-mocks': serverNoMocks,
    'service-access': serviceAccess,
    'service-definition': serviceDefinition,
    'shared-error-state': sharedErrorState,
    'shared-loading': sharedLoading,
    'shared-ui-patterns': sharedUiPatterns,
    'shared-ui-variants': sharedUiVariants,
    'sql-null-comparison': sqlNullComparison,
    'structured-logging': structuredLogging,
    'synchronous-transactions': synchronousTransactions,
    'test-classification': testClassification,
    'test-guard-assertions': testGuardAssertions,
    'test-infrastructure': testInfrastructure,
    'theme-colors': themeColors,
    'transaction-no-io': transactionNoIo,
    'validated-mutation': validatedMutation,
    'web-boundaries': webBoundaries,
    'web-e2e-harness': webE2eHarness,
    'web-page-contract': webPageContract,
    'web-presentation': webPresentation,
    'web-presentation-purity': webPresentationPurity,
    'web-query-contract': webQueryContract,
    'web-router-loaders': webRouterLoaders,
    'web-router-navigation': webRouterNavigation,
    'workflow-boundary': workflowBoundary,
    'workflow-persistence-boundary': workflowPersistenceBoundary
  }
});
