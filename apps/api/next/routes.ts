import "reflect-metadata";
import { resolve } from "node:path";
import { validateEnv } from "./common/config/env";
import { type Route, dto, uuid, queryValue } from "./http";
import { ConfigService, JwtService } from "./common/runtime";
import { TokenService } from "./modules/auth/token.service";
import { SimpleJobService } from "./common/jobs/simple-job.service";
import { TenantContext } from "./common/tenant/tenant-context";
import { FeaturesController, ToggleFeatureDto } from "./common/features/features.controller";
import { FeaturesService } from "./common/features/features.service";
import { AuditService } from "./common/audit/audit.service";
import { PrismaService } from "./prisma/prisma.service";
import { RolesController } from "./common/rbac/roles.controller";
import { PermissionsService } from "./common/auth/permissions.service";
import { AuthController } from "./modules/auth/auth.controller";
import { AuthService } from "./modules/auth/auth.service";
import { DevMailService } from "./common/mail/dev-mail.service";
import { SignupDto } from "./modules/auth/dto/signup.dto";
import { LoginDto } from "./modules/auth/dto/login.dto";
import {
  RefreshTokenDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  AcceptInviteDto,
} from "./modules/auth/dto/password.dto";
import { BranchController } from "./modules/branch/branch.controller";
import { BranchService } from "./modules/branch/branch.service";
import { CreateBranchDto, UpdateBranchDto } from "./modules/branch/dto/branch.dto";
import { CatalogController } from "./modules/catalog/catalog.module";
import { CatalogService } from "./modules/catalog/catalog.service";
import { CustomersController } from "./modules/customer/customer.module";
import { PricingController } from "./modules/customer/pricing";
import { DocumentSequenceController } from "./modules/document/document-sequence.controller";
import { DocumentSequenceService } from "./modules/document/document-sequence.service";
import { AllocateDocumentNumberDto, UpdateSequenceDto } from "./modules/document/dto/document.dto";
import { HealthController } from "./modules/health/health.controller";
import { InventoryController } from "./modules/inventory/inventory.module";
import { MemberController } from "./modules/member/member.controller";
import { MemberService } from "./modules/member/member.service";
import {
  InviteMemberDto,
  UpdateMemberDto,
  SetBranchAccessDto,
} from "./modules/member/dto/member.dto";
import { Onboarding } from "./modules/onboarding/onboarding.module";
import { Platform } from "./modules/onboarding/platform";
import { PosController } from "./modules/pos/pos.module";
import { PrescriptionFiles } from "./modules/pos/prescriptions";
import { LocalStorageService } from "./common/storage/local-storage.service";
import { WholesaleController } from "./modules/pos/wholesale";
import { Purchasing } from "./modules/purchase/purchase.module";
import { ReportsController } from "./modules/reports/reports.module";
import { TenantController } from "./modules/tenant/tenant.controller";
import { TenantService } from "./modules/tenant/tenant.service";
import { UpdateTenantSettingsDto } from "./modules/tenant/dto/update-tenant-settings.dto";

export function createServices() {
  const env = validateEnv(process.env);
  // Relative upload paths originally resolved from apps/api.
  const apiDir = resolve(process.cwd(), "../api");
  env.UPLOAD_DIR = resolve(apiDir, env.UPLOAD_DIR);
  if (env.UPLOAD_BACKUP_DIR) env.UPLOAD_BACKUP_DIR = resolve(apiDir, env.UPLOAD_BACKUP_DIR);
  const configService = new ConfigService(env);
  const jwtService = new JwtService(env.JWT_SECRET);
  const tokenService = new TokenService(jwtService, configService);
  const tenantContext = new TenantContext();
  const simpleJobService = new SimpleJobService(tenantContext);
  const featuresService = new FeaturesService(configService);
  const auditService = new AuditService();
  const prismaService = new PrismaService(configService, tenantContext);
  const featuresController = new FeaturesController(
    featuresService,
    auditService,
    prismaService,
    tenantContext,
  );
  const permissionsService = new PermissionsService(prismaService);
  const rolesController = new RolesController(permissionsService);
  const mailService = new DevMailService();
  const authService = new AuthService(
    prismaService,
    tokenService,
    auditService,
    mailService,
    tenantContext,
    configService,
    featuresService,
    permissionsService,
  );
  const authController = new AuthController(authService);
  const branchService = new BranchService(prismaService, tenantContext, auditService);
  const branchController = new BranchController(branchService);
  const catalogService = new CatalogService(
    permissionsService,
    prismaService,
    tenantContext,
    auditService,
  );
  const catalogController = new CatalogController(catalogService);
  const customersController = new CustomersController(
    prismaService,
    tenantContext,
    permissionsService,
    auditService,
  );
  const pricingController = new PricingController(prismaService, tenantContext, auditService);
  const documentSequenceService = new DocumentSequenceService(
    prismaService,
    tenantContext,
    auditService,
    featuresService,
  );
  const documentSequenceController = new DocumentSequenceController(documentSequenceService);
  const healthController = new HealthController(prismaService);
  const inventoryController = new InventoryController(
    prismaService,
    tenantContext,
    permissionsService,
    auditService,
  );
  const memberService = new MemberService(
    prismaService,
    tenantContext,
    auditService,
    tokenService,
    mailService,
    configService,
  );
  const memberController = new MemberController(memberService);
  const onboarding = new Onboarding(prismaService, tenantContext);
  const platform = new Platform(authService);
  const storageService = new LocalStorageService({
    rootDir: env.UPLOAD_DIR,
    maxBytes: env.UPLOAD_MAX_BYTES,
  });
  const prescriptionFiles = new PrescriptionFiles(configService, storageService);
  const posController = new PosController(
    prismaService,
    tenantContext,
    permissionsService,
    featuresService,
    auditService,
    documentSequenceService,
    prescriptionFiles,
  );
  const wholesaleController = new WholesaleController(
    prismaService,
    tenantContext,
    featuresService,
    permissionsService,
    auditService,
    documentSequenceService,
  );
  const purchasing = new Purchasing(
    prismaService,
    tenantContext,
    documentSequenceService,
    auditService,
  );
  const reportsController = new ReportsController(prismaService, tenantContext);
  const tenantService = new TenantService(prismaService, tenantContext, auditService);
  const tenantController = new TenantController(tenantService);

  const routes: Route[] = [
    { method: "GET", path: "features", run: () => featuresController.list() },
    {
      method: "PATCH",
      path: "features",
      permissions: ["settings.manage"],
      run: ({ body }) => featuresController.toggle(dto(ToggleFeatureDto, body)),
    },
    {
      method: "GET",
      path: "roles",
      permissions: ["member.view"],
      run: () => rolesController.list(),
    },
    {
      method: "POST",
      path: "auth/signup",
      public: true,
      run: ({ body, request, response }) =>
        authController.signup(dto(SignupDto, body), request, response),
    },
    {
      method: "GET",
      path: "auth/check-slug",
      public: true,
      run: ({ query }) => authController.checkSlug(queryValue(query, "slug")),
    },
    {
      method: "POST",
      path: "auth/login",
      public: true,
      status: 200,
      run: ({ body, request, response }) =>
        authController.login(dto(LoginDto, body), request, response),
    },
    {
      method: "POST",
      path: "auth/refresh",
      public: true,
      status: 200,
      run: ({ body, request, response }) =>
        authController.refresh(dto(RefreshTokenDto, body), request, response),
    },
    {
      method: "POST",
      path: "auth/logout",
      public: true,
      status: 200,
      run: ({ body, request, response }) =>
        authController.logout(dto(RefreshTokenDto, body), request, response),
    },
    {
      method: "POST",
      path: "auth/forgot-password",
      public: true,
      status: 202,
      run: ({ body }) => authController.forgotPassword(dto(ForgotPasswordDto, body)),
    },
    {
      method: "POST",
      path: "auth/reset-password",
      public: true,
      status: 200,
      run: ({ body }) => authController.resetPassword(dto(ResetPasswordDto, body)),
    },
    {
      method: "POST",
      path: "auth/accept-invite",
      public: true,
      status: 200,
      run: ({ body, request, response }) =>
        authController.acceptInvite(dto(AcceptInviteDto, body), request, response),
    },
    { method: "GET", path: "auth/me", run: () => authController.me() },
    {
      method: "GET",
      path: "branches",
      permissions: ["branch.view"],
      run: () => branchController.list(),
    },
    {
      method: "POST",
      path: "branches",
      permissions: ["branch.manage"],
      run: ({ body, request }) => branchController.create(dto(CreateBranchDto, body), request),
    },
    {
      method: "PATCH",
      path: "branches/:id",
      permissions: ["branch.manage"],
      run: ({ params, body, request }) =>
        branchController.update(params.id, dto(UpdateBranchDto, body), request),
    },
    {
      method: "DELETE",
      path: "branches/:id",
      permissions: ["branch.manage"],
      run: ({ params, request }) => branchController.deactivate(params.id, request),
    },
    {
      method: "GET",
      path: "catalog",
      permissions: ["catalog.view"],
      run: ({ query }) => catalogController.find(query),
    },
    {
      method: "GET",
      path: "catalog/references",
      permissions: ["catalog.view"],
      run: () => catalogController.references(),
    },
    {
      method: "POST",
      path: "catalog/medicines",
      permissions: ["catalog.manage"],
      run: ({ body }) => catalogController.add(body),
    },
    {
      method: "PUT",
      path: "catalog/medicines/:id",
      permissions: ["catalog.manage"],
      run: ({ params, body }) => catalogController.update(params.id, body),
    },
    {
      method: "DELETE",
      path: "catalog/medicines/:id",
      permissions: ["catalog.manage"],
      run: ({ params }) => catalogController.removeMedicine(params.id),
    },
    {
      method: "POST",
      path: "catalog/import",
      permissions: ["catalog.manage"],
      run: ({ body }) => catalogController.importRows(body),
    },
    {
      method: "POST",
      path: "catalog/rules",
      permissions: ["tax.manage"],
      run: ({ body }) => catalogController.addRule(body),
    },
    {
      method: "PUT",
      path: "catalog/rules/:id",
      permissions: ["tax.manage"],
      run: ({ params, body }) => catalogController.updateRule(params.id, body),
    },
    {
      method: "DELETE",
      path: "catalog/rules/:id",
      permissions: ["tax.manage"],
      run: ({ params }) => catalogController.removeRule(params.id),
    },
    {
      method: "POST",
      path: "catalog/references/:key",
      permissions: ["catalog.manage"],
      run: ({ params, body }) => catalogController.addReference(params.key, body),
    },
    {
      method: "PUT",
      path: "catalog/references/:key/:id",
      permissions: ["catalog.manage"],
      run: ({ params, body }) => catalogController.rename(params.key, params.id, body),
    },
    {
      method: "DELETE",
      path: "catalog/references/:key/:id",
      permissions: ["catalog.manage"],
      run: ({ params }) => catalogController.remove(params.key, params.id),
    },
    {
      method: "GET",
      path: "customers/:branch",
      permissions: ["customer.view"],
      run: ({ params, query }) => customersController.list(params.branch, query),
    },
    {
      method: "GET",
      path: "customers/:branch/aging",
      permissions: ["customer.view"],
      run: ({ params }) => customersController.aging(params.branch),
    },
    {
      method: "GET",
      path: "customers/:branch/reminders",
      permissions: ["customer.view"],
      run: ({ params, query }) =>
        customersController.reminders(params.branch, queryValue(query, "days")),
    },
    {
      method: "GET",
      path: "customers/:branch/:customer/statement",
      permissions: ["customer.view"],
      run: ({ params, query }) =>
        customersController.statement(params.branch, params.customer, query),
    },
    {
      method: "GET",
      path: "customers/:branch/:customer",
      permissions: ["customer.view"],
      run: ({ params }) => customersController.detail(params.branch, params.customer),
    },
    {
      method: "POST",
      path: "customers/:branch",
      permissions: ["customer.manage"],
      run: ({ params, body }) => customersController.write(params.branch, body),
    },
    {
      method: "GET",
      path: "pricing/:branch",
      permissions: ["pricing.manage"],
      run: ({ params }) => pricingController.read(params.branch),
    },
    {
      method: "POST",
      path: "pricing/:branch",
      permissions: ["pricing.manage"],
      run: ({ params, body }) => pricingController.write(params.branch, body),
    },
    {
      method: "GET",
      path: "document-sequences",
      permissions: ["document.sequence.view"],
      run: () => documentSequenceController.list(),
    },
    {
      method: "POST",
      path: "document-sequences/next",
      permissions: ["document.sequence.manage"],
      run: ({ body }) => documentSequenceController.next(dto(AllocateDocumentNumberDto, body)),
    },
    {
      method: "PATCH",
      path: "document-sequences/:id",
      permissions: ["document.sequence.manage"],
      run: ({ params, body, request }) =>
        documentSequenceController.configure(params.id, dto(UpdateSequenceDto, body), request),
    },
    { method: "GET", path: "health", public: true, run: () => healthController.check() },
    {
      method: "GET",
      path: "inventory/:branch",
      permissions: ["stock.view"],
      run: ({ params }) => inventoryController.list(params.branch),
    },
    {
      method: "GET",
      path: "inventory/:branch/movements/:batch",
      permissions: ["stock.view"],
      run: ({ params }) => inventoryController.history(params.branch, params.batch),
    },
    {
      method: "GET",
      path: "inventory/:branch/fefo",
      permissions: ["stock.view"],
      run: ({ params, query }) => inventoryController.preview(params.branch, query),
    },
    {
      method: "POST",
      path: "inventory/:branch/levels",
      permissions: ["stock.adjust"],
      run: ({ params, body }) => inventoryController.level(params.branch, body),
    },
    {
      method: "POST",
      path: "inventory/:branch/counts",
      permissions: ["stock.adjust"],
      run: ({ params, body }) => inventoryController.count(params.branch, body),
    },
    {
      method: "POST",
      path: "inventory/:branch/review",
      permissions: ["stock.approve"],
      run: ({ params, body }) => inventoryController.review(params.branch, body),
    },
    {
      method: "POST",
      path: "inventory/:branch/acknowledge",
      permissions: ["stock.approve"],
      run: ({ params, body }) => inventoryController.acknowledge(params.branch, body),
    },
    {
      method: "GET",
      path: "tenant/members",
      permissions: ["member.view"],
      run: () => memberController.list(),
    },
    {
      method: "POST",
      path: "tenant/members/invite",
      permissions: ["member.invite"],
      run: ({ body, request }) => memberController.invite(dto(InviteMemberDto, body), request),
    },
    {
      method: "POST",
      path: "tenant/members/:id/invite-link",
      permissions: ["member.invite"],
      run: ({ params, request }) => memberController.renewInvite(uuid(params.id), request),
    },
    {
      method: "PATCH",
      path: "tenant/members/:id",
      permissions: ["member.manage"],
      run: ({ params, body, request }) =>
        memberController.update(uuid(params.id), dto(UpdateMemberDto, body), request),
    },
    {
      method: "DELETE",
      path: "tenant/members/:id",
      permissions: ["member.manage"],
      status: 204,
      run: ({ params, request }) => memberController.remove(uuid(params.id), request),
    },
    {
      method: "PUT",
      path: "tenant/members/:id/branches",
      permissions: ["member.manage"],
      run: ({ params, body, request }) =>
        memberController.setBranches(params.id, dto(SetBranchAccessDto, body), request),
    },
    {
      method: "GET",
      path: "onboarding/:branch",
      run: ({ params }) => onboarding.status(params.branch),
    },
    {
      method: "POST",
      path: "onboarding/:branch",
      run: ({ params, body }) => onboarding.save(params.branch, body),
    },
    {
      method: "POST",
      path: "platform/login",
      public: true,
      run: ({ body, request }) => platform.login(body, request.ip),
    },
    {
      method: "POST",
      path: "platform/pharmacies",
      public: true,
      run: ({ request, body }) =>
        platform.createPharmacy(request.headers["authorization"], body, request.ip),
    },
    {
      method: "POST",
      path: "platform",
      public: true,
      run: ({ request, body }) => platform.run(request.headers["authorization"], body, request.ip),
    },
    {
      method: "GET",
      path: "pos/:branch/customers",
      permissions: ["sale.create"],
      run: ({ params }) => posController.customers(params.branch),
    },
    {
      method: "POST",
      path: "pos/:branch/customers",
      permissions: ["sale.create"],
      run: ({ params, body }) => posController.createCustomer(params.branch, body),
    },
    {
      method: "GET",
      path: "pos/:branch/customers/:customer",
      permissions: ["sale.create"],
      run: ({ params }) => posController.ledger(params.branch, params.customer),
    },
    {
      method: "POST",
      path: "pos/:branch/collect",
      permissions: ["sale.create"],
      run: ({ params, body }) => posController.recover(params.branch, body),
    },
    {
      method: "GET",
      path: "pos/:branch/shifts",
      permissions: ["sale.create"],
      run: ({ params }) => posController.report(params.branch),
    },
    {
      method: "POST",
      path: "pos/:branch/shifts",
      permissions: ["sale.create"],
      run: ({ params, body }) => posController.changeShift(params.branch, body),
    },
    {
      method: "POST",
      path: "pos/:branch/returns",
      permissions: ["sale.create"],
      run: ({ params, body }) => posController.refund(params.branch, body),
    },
    {
      method: "POST",
      path: "pos/:branch/receipts/:sale/prescriptions",
      permissions: ["sale.create"],
      upload: true,
      run: ({ params, file }) => posController.upload(params.branch, params.sale, file),
    },
    {
      method: "GET",
      path: "pos/:branch/prescriptions/:image",
      permissions: ["sale.create"],
      run: ({ params }) => posController.image(params.branch, params.image),
    },
    {
      method: "GET",
      path: "pos/:branch/receipts",
      permissions: ["sale.create"],
      run: ({ params, query }) => posController.receipts(params.branch, queryValue(query, "q")),
    },
    {
      method: "GET",
      path: "pos/:branch/receipts/:sale",
      permissions: ["sale.create"],
      run: ({ params }) => posController.receipt(params.branch, params.sale),
    },
    {
      method: "GET",
      path: "pos/:branch/products",
      permissions: ["sale.create"],
      run: ({ params, query }) =>
        posController.search(
          params.branch,
          queryValue(query, "q"),
          queryValue(query, "form"),
          queryValue(query, "page"),
        ),
    },
    {
      method: "GET",
      path: "pos/:branch/forms",
      permissions: ["sale.create"],
      run: ({ params }) => posController.forms(params.branch),
    },
    {
      method: "GET",
      path: "pos/:branch/held",
      permissions: ["sale.create"],
      run: ({ params }) => posController.held(params.branch),
    },
    {
      method: "POST",
      path: "pos/:branch/hold",
      permissions: ["sale.create"],
      run: ({ params, body }) => posController.hold(params.branch, body),
    },
    {
      method: "GET",
      path: "pos/:branch/held/:id",
      permissions: ["sale.create"],
      run: ({ params }) => posController.resume(params.branch, params.id),
    },
    {
      method: "POST",
      path: "pos/:branch/quote",
      permissions: ["sale.create"],
      run: ({ params, body }) => posController.quote(params.branch, body),
    },
    {
      method: "POST",
      path: "pos/:branch/checkout",
      permissions: ["sale.create"],
      run: ({ params, body }) => posController.commit(params.branch, body),
    },
    {
      method: "GET",
      path: "wholesale/:branch",
      permissions: ["sale.create"],
      run: ({ params }) => wholesaleController.options(params.branch),
    },
    {
      method: "GET",
      path: "wholesale/:branch/rates/:customer",
      permissions: ["sale.create"],
      run: ({ params }) => wholesaleController.rates(params.branch, params.customer),
    },
    {
      method: "GET",
      path: "wholesale/:branch/returns",
      permissions: ["sale.create"],
      run: ({ params, query }) =>
        wholesaleController.returns(params.branch, queryValue(query, "q")),
    },
    {
      method: "GET",
      path: "wholesale/:branch/returns/:sale",
      permissions: ["sale.create"],
      run: ({ params }) => wholesaleController.returnLines(params.branch, params.sale),
    },
    {
      method: "POST",
      path: "wholesale/:branch/returns",
      permissions: ["sale.create"],
      run: ({ params, body }) => wholesaleController.recordReturn(params.branch, body),
    },
    {
      method: "POST",
      path: "wholesale/:branch/claims",
      permissions: ["sale.create"],
      run: ({ params, body }) => wholesaleController.claim(params.branch, body),
    },
    {
      method: "POST",
      path: "wholesale/:branch/quote",
      permissions: ["sale.create"],
      run: ({ params, body }) => wholesaleController.quote(params.branch, body),
    },
    {
      method: "GET",
      path: "wholesale/:branch/invoices/:sale",
      permissions: ["sale.create"],
      run: ({ params }) => wholesaleController.invoiceDocument(params.branch, params.sale),
    },
    {
      method: "PATCH",
      path: "wholesale/:branch/invoices/:sale",
      permissions: ["sale.create", "customer.manage"],
      run: ({ params, body }) => wholesaleController.editInvoice(params.branch, params.sale, body),
    },
    {
      method: "DELETE",
      path: "wholesale/:branch/invoices/:sale",
      permissions: ["sale.create", "customer.manage"],
      run: ({ params }) => wholesaleController.voidInvoice(params.branch, params.sale),
    },
    {
      method: "POST",
      path: "wholesale/:branch/checkout",
      permissions: ["sale.create"],
      run: ({ params, body }) => wholesaleController.commit(params.branch, body),
    },
    {
      method: "GET",
      path: "purchasing/:branch",
      permissions: ["purchase.manage"],
      run: ({ params }) => purchasing.list(params.branch),
    },
    {
      method: "POST",
      path: "purchasing/:branch",
      permissions: ["purchase.manage"],
      run: ({ params, body }) => purchasing.write(params.branch, body),
    },
    {
      method: "GET",
      path: "reports/:branch",
      permissions: ["report.view"],
      run: ({ params, query }) => reportsController.report(params.branch, query),
    },
    {
      method: "GET",
      path: "tenant",
      permissions: ["settings.view"],
      run: () => tenantController.get(),
    },
    {
      method: "PATCH",
      path: "tenant/settings",
      permissions: ["settings.manage"],
      run: ({ body, request }) =>
        tenantController.updateSettings(dto(UpdateTenantSettingsDto, body), request),
    },
  ];
  return {
    routes,
    configService,
    tokenService,
    tenantContext,
    prismaService,
    permissionsService,
    prescriptionFiles,
    platform,
    simpleJobService,
  };
}
export type Services = ReturnType<typeof createServices>;
