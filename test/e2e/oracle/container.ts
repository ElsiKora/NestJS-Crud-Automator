import type { TypeOrmModuleOptions } from "@nestjs/typeorm";
import type { StartedTestContainer } from "testcontainers";

import { GenericContainer, getContainerRuntimeClient, Wait } from "testcontainers";

const ORACLE_PORT: number = 1521;
const ORACLE_PASSWORD: string = "secret";
const ORACLE_USER: string = "crud";
const ORACLE_STARTUP_TIMEOUT: number = 240_000;
// The suites throw the database away, so a stop kills it instead of waiting for an orderly shutdown
const ORACLE_STOP_TIMEOUT: number = 0;
// The longest an afterAll of an Oracle suite waits for the app and the container to stop on a loaded machine
export const ORACLE_TEARDOWN_TIMEOUT: number = 300_000;
// Set to "skip" by a CI job that leaves the Oracle suites to another job of its matrix, since they add minutes to each job they run in
const ORACLE_E2E_SKIP_VALUE: string = "skip";

/**
 * An Oracle Database image an e2e suite runs on.
 */
export interface IOracleVersion {
	// Architectures of the container runtime the image runs on, as Docker names them; any when absent
	architectures?: ReadonlyArray<string>;
	// Image of the faststart build, which ships a created database
	image: string;
	name: string;
	// Pluggable database the image creates the application user in
	serviceName: string;
}

// Oracle Database 23ai Free, built for amd64 and arm64
export const ORACLE_FREE_23: IOracleVersion = { image: "gvenzl/oracle-free:23-slim-faststart", name: "Oracle Database 23ai Free", serviceName: "FREEPDB1" };

// Oracle Database 21c Express Edition, built for amd64 only: it does not start under emulation on arm64, so it skips there
export const ORACLE_XE_21: IOracleVersion = { architectures: ["x86_64"], image: "gvenzl/oracle-xe:21-slim-faststart", name: "Oracle Database 21c Express Edition", serviceName: "XEPDB1" };

/**
 * A started Oracle container with the version it runs.
 */
export interface IStartedOracle {
	container: StartedTestContainer;
	version: IOracleVersion;
}

/**
 * Starts an Oracle Database container for an e2e suite, or answers undefined when this machine cannot run it, so the suite skips instead of failing where no Docker or no image for its architecture is at hand.
 * It answers undefined as well when `ORACLE_E2E` is "skip", which a CI job sets when another job of its matrix runs the Oracle suites.
 * The image creates the application user the suite connects as, in the pluggable database of the version.
 * @param {IOracleVersion} [version] - Version to start, Oracle Database 23ai Free by default.
 * @returns {Promise<IStartedOracle | undefined>} The started container, or undefined when it could not start.
 */
export async function startOracleContainer(version: IOracleVersion = ORACLE_FREE_23): Promise<IStartedOracle | undefined> {
	if (process.env.ORACLE_E2E === ORACLE_E2E_SKIP_VALUE) {
		console.warn(`${version.name} e2e skipped: ORACLE_E2E is "${ORACLE_E2E_SKIP_VALUE}"`);

		return undefined;
	}

	try {
		const architecture: string = (await getContainerRuntimeClient()).info.containerRuntime.architecture;

		if (version.architectures && !version.architectures.includes(architecture)) {
			console.warn(`${version.name} e2e skipped: its image does not run on ${architecture}`);

			return undefined;
		}

		const container: StartedTestContainer = await new GenericContainer(version.image).withEnvironment({ APP_USER: ORACLE_USER, APP_USER_PASSWORD: ORACLE_PASSWORD, ORACLE_PASSWORD }).withExposedPorts(ORACLE_PORT).withWaitStrategy(Wait.forLogMessage("DATABASE IS READY TO USE!")).withStartupTimeout(ORACLE_STARTUP_TIMEOUT).start();

		return { container, version };
	} catch (error: unknown) {
		console.warn(`${version.name} e2e skipped: its container did not start (${error instanceof Error ? error.message : String(error)})`);

		return undefined;
	}
}

/**
 * Stops and removes a started Oracle container without waiting for an orderly database shutdown.
 * @param {IStartedOracle | undefined} oracle - Started Oracle container, or undefined when none started.
 * @returns {Promise<void>} Resolves once the container is removed.
 */
export async function stopOracleContainer(oracle: IStartedOracle | undefined): Promise<void> {
	await oracle?.container.stop({ timeout: ORACLE_STOP_TIMEOUT });
}

/**
 * The TypeORM connection of a started Oracle container, as the application user, on a dropped and synchronized schema.
 * @param {IStartedOracle} oracle - Started Oracle container.
 * @param {TypeOrmModuleOptions["entities"]} entities - Entities of the suite.
 * @returns {TypeOrmModuleOptions} Connection options.
 */
export function oracleConnection(oracle: IStartedOracle, entities: TypeOrmModuleOptions["entities"]): TypeOrmModuleOptions {
	return { dropSchema: true, entities, host: oracle.container.getHost(), password: ORACLE_PASSWORD, port: oracle.container.getMappedPort(ORACLE_PORT), serviceName: oracle.version.serviceName, synchronize: true, type: "oracle", username: ORACLE_USER };
}
