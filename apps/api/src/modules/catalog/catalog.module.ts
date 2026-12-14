import { Body, Controller, Get, Post, Put, Delete, Query, Param, Module } from "@nestjs/common";
import { RequirePermissions } from "../../common/auth/decorators";
import { CatalogService } from "./catalog.service";
import { group, parse, referenceInput } from "./schema";

@Controller("catalog")
class CatalogController {
  constructor(private readonly catalog: CatalogService) {}
  @Get()
  @RequirePermissions("catalog.view")
  find(@Query() query: unknown) {
    return this.catalog.find(query);
  }

  @Get("references")
  @RequirePermissions("catalog.view")
  references() {
    return this.catalog.references();
  }

  @Post("medicines")
  @RequirePermissions("catalog.manage")
  add(@Body() body: unknown) {
    return this.catalog.save(body);
  }

  @Put("medicines/:id")
  @RequirePermissions("catalog.manage")
  update(@Param("id") id: string, @Body() body: unknown) {
    return this.catalog.save(body, id);
  }

  @Delete("medicines/:id")
  @RequirePermissions("catalog.manage")
  removeMedicine(@Param("id") id: string) {
    return this.catalog.removeMedicine(id);
  }

  @Post("import")
  @RequirePermissions("catalog.manage")
  importRows(@Body() body: unknown) {
    return this.catalog.importRows(body);
  }

  @Post("rules")
  @RequirePermissions("tax.manage")
  addRule(@Body() body: unknown) {
    return this.catalog.saveRule(body);
  }

  @Put("rules/:id")
  @RequirePermissions("tax.manage")
  updateRule(@Param("id") id: string, @Body() body: unknown) {
    return this.catalog.saveRule(body, id);
  }

  @Delete("rules/:id")
  @RequirePermissions("tax.manage")
  removeRule(@Param("id") id: string) {
    return this.catalog.removeRule(id);
  }

  @Post("references/:key")
  @RequirePermissions("catalog.manage")
  addReference(@Param("key") key: string, @Body() body: unknown) {
    return this.catalog.reference(parse(group, key), parse(referenceInput, body).name);
  }
  @Put("references/:key/:id")
  @RequirePermissions("catalog.manage")
  rename(@Param("key") key: string, @Param("id") id: string, @Body() body: unknown) {
    return this.catalog.reference(parse(group, key), parse(referenceInput, body).name, id);
  }
  @Delete("references/:key/:id")
  @RequirePermissions("catalog.manage")
  remove(@Param("key") key: string, @Param("id") id: string) {
    return this.catalog.reference(parse(group, key), null, id);
  }
}

@Module({ controllers: [CatalogController], providers: [CatalogService] })
export class CatalogModule {}
