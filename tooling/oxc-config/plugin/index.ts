import { definePlugin } from 'vite-plus/lint/plugins';

import aiReadiness from './rules/ai-readiness.ts';
import assertionBoundary from './rules/assertion-boundary.ts';
import browserBoundary from './rules/browser-boundary.ts';
import buildArtifactOwnership from './rules/build-artifact-ownership.ts';
import clientApiBoundary from './rules/client-api-boundary.ts';
import contractsBoundary from './rules/contracts-boundary.ts';
import databaseOwnership from './rules/database-ownership.ts';
import decodePersistedJson from './rules/decode-persisted-json.ts';
import dictationBoundary from './rules/dictation-boundary.ts';
import effectAbortSignal from './rules/effect-abort-signal.ts';
import effectBoundedConcurrency from './rules/effect-bounded-concurrency.ts';
import effectBoundedRetries from './rules/effect-bounded-retries.ts';
import effectLazyBoundary from './rules/effect-lazy-boundary.ts';
import effectNoDiscarded from './rules/effect-no-discarded.ts';
import effectNoOrDie from './rules/effect-no-or-die.ts';
import effectNoSwallowedFailures from './rules/effect-no-swallowed-failures.ts';
import effectNoThrow from './rules/effect-no-throw.ts';
import effectRuntimeBoundary from './rules/effect-runtime-boundary.ts';
import effectScopedFibers from './rules/effect-scoped-fibers.ts';
import effectTryPromise from './rules/effect-try-promise.ts';
import executedQuery from './rules/executed-query.ts';
import guardedMutations from './rules/guarded-mutations.ts';
import iconAliases from './rules/icon-aliases.ts';
import injectedValueImports from './rules/injected-value-imports.ts';
import integrationTestEnvironment from './rules/integration-test-environment.ts';
import noDeepRelativeImports from './rules/no-deep-relative-imports.ts';
import noDoubleAssertion from './rules/no-double-assertion.ts';
import noErrorMessageMatching from './rules/no-error-message-matching.ts';
import noLossyIds from './rules/no-lossy-ids.ts';
import noNonNullQueryResults from './rules/no-non-null-query-results.ts';
import parameterizedSql from './rules/parameterized-sql.ts';
import preserveErrorCause from './rules/preserve-error-cause.ts';
import serverDependencies from './rules/server-dependencies.ts';
import serverLayout from './rules/server-layout.ts';
import serverNoMocks from './rules/server-no-mocks.ts';
import sharedErrorState from './rules/shared-error-state.ts';
import sharedLoading from './rules/shared-loading.ts';
import sharedUiPatterns from './rules/shared-ui-patterns.ts';
import sharedUiVariants from './rules/shared-ui-variants.ts';
import sqlNullComparison from './rules/sql-null-comparison.ts';
import synchronousTransactions from './rules/synchronous-transactions.ts';
import testGuardAssertions from './rules/test-guard-assertions.ts';
import testInfrastructure from './rules/test-infrastructure.ts';
import themeColors from './rules/theme-colors.ts';
import transactionNoIo from './rules/transaction-no-io.ts';
import webE2eHarness from './rules/web-e2e-harness.ts';
import webPageContract from './rules/web-page-contract.ts';
import webPresentation from './rules/web-presentation.ts';
import webPresentationPurity from './rules/web-presentation-purity.ts';
import webRouterLoaders from './rules/web-router-loaders.ts';
import webRouterNavigation from './rules/web-router-navigation.ts';

export default definePlugin({
  meta: { name: 'study' },
  rules: {
    'ai-readiness': aiReadiness,
    'assertion-boundary': assertionBoundary,
    'browser-boundary': browserBoundary,
    'build-artifact-ownership': buildArtifactOwnership,
    'client-api-boundary': clientApiBoundary,
    'contracts-boundary': contractsBoundary,
    'database-ownership': databaseOwnership,
    'decode-persisted-json': decodePersistedJson,
    'dictation-boundary': dictationBoundary,
    'effect-abort-signal': effectAbortSignal,
    'effect-bounded-concurrency': effectBoundedConcurrency,
    'effect-bounded-retries': effectBoundedRetries,
    'effect-lazy-boundary': effectLazyBoundary,
    'effect-no-discarded': effectNoDiscarded,
    'effect-no-or-die': effectNoOrDie,
    'effect-no-swallowed-failures': effectNoSwallowedFailures,
    'effect-no-throw': effectNoThrow,
    'effect-runtime-boundary': effectRuntimeBoundary,
    'effect-scoped-fibers': effectScopedFibers,
    'effect-try-promise': effectTryPromise,
    'executed-query': executedQuery,
    'guarded-mutations': guardedMutations,
    'icon-aliases': iconAliases,
    'injected-value-imports': injectedValueImports,
    'integration-test-environment': integrationTestEnvironment,
    'no-deep-relative-imports': noDeepRelativeImports,
    'no-double-assertion': noDoubleAssertion,
    'no-error-message-matching': noErrorMessageMatching,
    'no-lossy-ids': noLossyIds,
    'no-non-null-query-results': noNonNullQueryResults,
    'parameterized-sql': parameterizedSql,
    'preserve-error-cause': preserveErrorCause,
    'server-dependencies': serverDependencies,
    'server-layout': serverLayout,
    'server-no-mocks': serverNoMocks,
    'shared-error-state': sharedErrorState,
    'shared-loading': sharedLoading,
    'shared-ui-patterns': sharedUiPatterns,
    'shared-ui-variants': sharedUiVariants,
    'sql-null-comparison': sqlNullComparison,
    'synchronous-transactions': synchronousTransactions,
    'test-guard-assertions': testGuardAssertions,
    'test-infrastructure': testInfrastructure,
    'theme-colors': themeColors,
    'transaction-no-io': transactionNoIo,
    'web-e2e-harness': webE2eHarness,
    'web-page-contract': webPageContract,
    'web-presentation': webPresentation,
    'web-presentation-purity': webPresentationPurity,
    'web-router-loaders': webRouterLoaders,
    'web-router-navigation': webRouterNavigation
  }
});
