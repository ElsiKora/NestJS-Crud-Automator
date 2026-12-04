/**
 * Resolves a lazy response type, such as `type: () => Dto`, to the type it returns, so a documented response refers to the class rather than to the function.
 * A function is lazy when Swagger treats it as lazy, by the name `type` it takes as an object property, or when it has no prototype, as an arrow function inside an array (`[() => Dto]`) has; a class or a built-in constructor is returned as it is.
 * @param {unknown} type - Configured response type.
 * @returns {unknown} The type a lazy function returns, or the type itself.
 */
export function ApiRouteResolveLazyResponseType(type: unknown): unknown {
	if (typeof type === "function" && (type.name === "type" || !Object.hasOwn(type, "prototype"))) {
		return (type as () => unknown)();
	}

	return type;
}
