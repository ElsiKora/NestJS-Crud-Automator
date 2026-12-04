import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiAuthorizationPolicySubscriberRegistration } from "@interface/class/api/authorization";

export class PolicySubscriberWrapper {
	public registrations: Array<IApiAuthorizationPolicySubscriberRegistration<IApiBaseEntity>>;

	constructor(
		private readonly name: string,
		registrations: Array<IApiAuthorizationPolicySubscriberRegistration<IApiBaseEntity>> = [],
	) {
		this.registrations = registrations;
	}

	public addRegistration(registration: IApiAuthorizationPolicySubscriberRegistration<IApiBaseEntity>): void {
		this.registrations.push(registration);
		this.registrations.sort((a: IApiAuthorizationPolicySubscriberRegistration<IApiBaseEntity>, b: IApiAuthorizationPolicySubscriberRegistration<IApiBaseEntity>) => (b.priority ?? 0) - (a.priority ?? 0));
	}

	public getName(): string {
		return this.name;
	}

	public getRegistrationCount(): number {
		return this.registrations.length;
	}

	/**
	 * Removes one registration by identity and keeps the priority order of the rest.
	 * @param {IApiAuthorizationPolicySubscriberRegistration<IApiBaseEntity>} registration - Stored registration to remove.
	 * @returns {boolean} True when the registration was found and removed.
	 */
	public removeRegistration(registration: IApiAuthorizationPolicySubscriberRegistration<IApiBaseEntity>): boolean {
		const registrationCount: number = this.registrations.length;

		this.registrations = this.registrations.filter((storedRegistration: IApiAuthorizationPolicySubscriberRegistration<IApiBaseEntity>) => storedRegistration !== registration);

		return this.registrations.length !== registrationCount;
	}
}
