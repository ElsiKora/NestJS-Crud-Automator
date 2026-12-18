import "reflect-metadata";

import type { IApiControllerParametersSource } from "../../../../../../../src/index";

import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";
import { describe, expect, it } from "vitest";

import * as packageRoot from "../../../../../../../src/index";

@Entity("parameters_source_export_rows")
class ParametersSourceExportEntity {
	@packageRoot.ApiPropertyDescribe({ description: "parametersSourceExportId", type: packageRoot.EApiPropertyDescribeType.UUID })
	@PrimaryGeneratedColumn("uuid")
	public id!: string;

	@packageRoot.ApiPropertyDescribe({ description: "parametersSourceExportName", exampleValue: "Name", format: packageRoot.EApiPropertyStringType.STRING, maxLength: 20, minLength: 1, pattern: "/^.+$/", type: packageRoot.EApiPropertyDescribeType.STRING })
	@Column({ type: "varchar" })
	public name!: string;
}

class ParametersSourceExportDto {
	@packageRoot.ApiPropertyCopy({ dtoType: packageRoot.EApiDtoType.PARAMETERS, entity: ParametersSourceExportEntity, method: packageRoot.EApiRouteType.GET, propertyName: "id" })
	public rowId!: string;

	@packageRoot.ApiPropertyCopy({ dtoType: packageRoot.EApiDtoType.BODY, entity: ParametersSourceExportEntity, method: packageRoot.EApiRouteType.CREATE, propertyName: "name" })
	public title!: string;
}

describe("API_CONTROLLER_PARAMETERS_SOURCE_METADATA_KEY exported from the package root", () => {
	it("exports the key with its string unchanged", () => {
		expect(packageRoot.API_CONTROLLER_PARAMETERS_SOURCE_METADATA_KEY).toBe("API_CONTROLLER_PARAMETERS_SOURCE_METADATA_KEY");
	});

	it("keeps the PARAMETERS DTO and auto copy keys private", () => {
		expect(packageRoot).not.toHaveProperty("API_CONTROLLER_PARAMETERS_DTO_METADATA_KEY");
		expect(packageRoot).not.toHaveProperty("API_CONTROLLER_PARAMETERS_AUTO_COPY_METADATA_KEY");
	});

	it("reads the source column ApiPropertyCopy records on each host property", () => {
		const idSource: IApiControllerParametersSource | undefined = Reflect.getMetadata(packageRoot.API_CONTROLLER_PARAMETERS_SOURCE_METADATA_KEY, ParametersSourceExportDto.prototype, "rowId") as IApiControllerParametersSource | undefined;
		const nameSource: IApiControllerParametersSource | undefined = Reflect.getMetadata(packageRoot.API_CONTROLLER_PARAMETERS_SOURCE_METADATA_KEY, ParametersSourceExportDto.prototype, "title") as IApiControllerParametersSource | undefined;

		expect(idSource?.column.name).toBe("id");
		expect(idSource?.column.isPrimary).toBe(true);
		expect(idSource?.metadata).toMatchObject({ description: "parametersSourceExportId", type: packageRoot.EApiPropertyDescribeType.UUID });
		expect(idSource?.entityMetadata.name).toBe(ParametersSourceExportEntity.name);
		expect(nameSource?.column.name).toBe("name");
		expect(nameSource?.metadata).toMatchObject({ description: "parametersSourceExportName", maxLength: 20, type: packageRoot.EApiPropertyDescribeType.STRING });
	});

	it("records nothing on a property no copy decorates", () => {
		expect(Reflect.getMetadata(packageRoot.API_CONTROLLER_PARAMETERS_SOURCE_METADATA_KEY, ParametersSourceExportDto.prototype, "missing")).toBeUndefined();
	});
});
