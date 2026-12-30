import { CatalogService } from "./catalog.service";
import { group, parse, referenceInput } from "./schema";

export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  find(query: unknown) {
    return this.catalog.find(query);
  }

  references() {
    return this.catalog.references();
  }

  add(body: unknown) {
    return this.catalog.save(body);
  }

  update(id: string, body: unknown) {
    return this.catalog.save(body, id);
  }

  removeMedicine(id: string) {
    return this.catalog.removeMedicine(id);
  }

  importRows(body: unknown) {
    return this.catalog.importRows(body);
  }

  addRule(body: unknown) {
    return this.catalog.saveRule(body);
  }

  updateRule(id: string, body: unknown) {
    return this.catalog.saveRule(body, id);
  }

  removeRule(id: string) {
    return this.catalog.removeRule(id);
  }

  addReference(key: string, body: unknown) {
    return this.catalog.reference(parse(group, key), parse(referenceInput, body).name);
  }

  rename(key: string, id: string, body: unknown) {
    return this.catalog.reference(parse(group, key), parse(referenceInput, body).name, id);
  }

  remove(key: string, id: string) {
    return this.catalog.reference(parse(group, key), null, id);
  }
}
