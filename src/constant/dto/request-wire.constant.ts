const CONFIGURED_DTOS_METADATA_KEY: string = "crud-automator:request-wire-configured-dtos";
const TEXT_PARSER_METADATA_KEY: string = "crud-automator:request-wire-text-parser";

export const REQUEST_WIRE_DTO_CONSTANT: {
	readonly CONFIGURED_DTOS_METADATA_KEY: string;
	readonly TEXT_PARSER_METADATA_KEY: string;
} = {
	CONFIGURED_DTOS_METADATA_KEY,
	TEXT_PARSER_METADATA_KEY,
} as const;
