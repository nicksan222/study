import { definePlugin } from 'vite-plus/lint/plugins';

import aiReadiness from './rules/ai-readiness.ts';
import appBackend from './rules/app-backend.ts';
import assertionBoundary from './rules/assertion-boundary.ts';
import browserBoundary from './rules/browser-boundary.ts';
import buildArtifactOwnership from './rules/build-artifact-ownership.ts';
import clientApiBoundary from './rules/client-api-boundary.ts';
import contractValidation from './rules/contract-validation.ts';
import contractsBoundary from './rules/contracts-boundary.ts';
import controllerShape from './rules/controller-shape.ts';
import databaseOwnership from './rules/database-ownership.ts';
import decodePersistedJson from './rules/decode-persisted-json.ts';
import dictationBoundary from './rules/dictation-boundary.ts';
import environment from './rules/environment.ts';
import executedQuery from './rules/executed-query.ts';
import featureErrors from './rules/feature-errors.ts';
import featureTableWrites from './rules/feature-table-writes.ts';
import forbiddenPackages from './rules/forbidden-packages.ts';
import guardedMutations from './rules/guarded-mutations.ts';
import iconAliases from './rules/icon-aliases.ts';
import injectedValueImports from './rules/injected-value-imports.ts';
import inputPipes from './rules/input-pipes.ts';
import integrationTestEnvironment from './rules/integration-test-environment.ts';
import namedOutlines from './rules/named-outlines.ts';
import noDeepRelativeImports from './rules/no-deep-relative-imports.ts';
import noDoubleAssertion from './rules/no-double-assertion.ts';
import noErrorMessageMatching from './rules/no-error-message-matching.ts';
import noLossyIds from './rules/no-lossy-ids.ts';
import noNonNullQueryResults from './rules/no-non-null-query-results.ts';
import parameterizedSql from './rules/parameterized-sql.ts';
import preserveErrorCause from './rules/preserve-error-cause.ts';
import readableQuery from './rules/readable-query.ts';
import serverConfiguration from './rules/server-configuration.ts';
import serverDependencies from './rules/server-dependencies.ts';
import serverLayout from './rules/server-layout.ts';
import serverNoMocks from './rules/server-no-mocks.ts';
import serverPortable from './rules/server-portable.ts';
import serverSpecHarness from './rules/server-spec-harness.ts';
import serverStubServers from './rules/server-stub-servers.ts';
import serverValidation from './rules/server-validation.ts';
import sharedAiRecovery from './rules/shared-ai-recovery.ts';
import sharedErrorState from './rules/shared-error-state.ts';
import sharedLoading from './rules/shared-loading.ts';
import sharedUiPatterns from './rules/shared-ui-patterns.ts';
import sharedUiVariants from './rules/shared-ui-variants.ts';
import sqlNullComparison from './rules/sql-null-comparison.ts';
import strategyDispatch from './rules/strategy-dispatch.ts';
import synchronousTransactions from './rules/synchronous-transactions.ts';
import tableDefinition from './rules/table-definition.ts';
import testGuardAssertions from './rules/test-guard-assertions.ts';
import testInfrastructure from './rules/test-infrastructure.ts';
import themeColors from './rules/theme-colors.ts';
import transactionNoIo from './rules/transaction-no-io.ts';
import webE2eHarness from './rules/web-e2e-harness.ts';
import webPageContract from './rules/web-page-contract.ts';
import webPresentationPurity from './rules/web-presentation-purity.ts';
import webPresentation from './rules/web-presentation.ts';
import webRouterLoaders from './rules/web-router-loaders.ts';
import webRouterNavigation from './rules/web-router-navigation.ts';

export default definePlugin({
  meta: { name: 'study' },
  rules: {
    'ai-readiness': aiReadiness,
    'assertion-boundary': assertionBoundary,
    'browser-boundary': browserBoundary,
    'app-backend': appBackend,
    'build-artifact-ownership': buildArtifactOwnership,
    'client-api-boundary': clientApiBoundary,
    'contracts-boundary': contractsBoundary,
    'controller-shape': controllerShape,
    'database-ownership': databaseOwnership,
    'decode-persisted-json': decodePersistedJson,
    'dictation-boundary': dictationBoundary,
    'executed-query': executedQuery,
    environment,
    'feature-errors': featureErrors,
    'feature-table-writes': featureTableWrites,
    'forbidden-packages': forbiddenPackages,
    'guarded-mutations': guardedMutations,
    'icon-aliases': iconAliases,
    'injected-value-imports': injectedValueImports,
    'input-pipes': inputPipes,
    'integration-test-environment': integrationTestEnvironment,
    'no-deep-relative-imports': noDeepRelativeImports,
    'named-outlines': namedOutlines,
    'no-double-assertion': noDoubleAssertion,
    'no-error-message-matching': noErrorMessageMatching,
    'no-lossy-ids': noLossyIds,
    'no-non-null-query-results': noNonNullQueryResults,
    'parameterized-sql': parameterizedSql,
    'preserve-error-cause': preserveErrorCause,
    'readable-query': readableQuery,
    'server-configuration': serverConfiguration,
    'server-dependencies': serverDependencies,
    'server-layout': serverLayout,
    'server-no-mocks': serverNoMocks,
    'server-portable': serverPortable,
    'server-spec-harness': serverSpecHarness,
    'server-validation': serverValidation,
    'contract-validation': contractValidation,
    'server-stub-servers': serverStubServers,
    'shared-ai-recovery': sharedAiRecovery,
    'shared-error-state': sharedErrorState,
    'shared-loading': sharedLoading,
    'shared-ui-patterns': sharedUiPatterns,
    'shared-ui-variants': sharedUiVariants,
    'sql-null-comparison': sqlNullComparison,
    'strategy-dispatch': strategyDispatch,
    'synchronous-transactions': synchronousTransactions,
    'table-definition': tableDefinition,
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
