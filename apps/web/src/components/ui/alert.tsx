export function Alert({
  tone,
  children,
}: {
  tone: "danger" | "success";
  children: React.ReactNode;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={`rounded-md border px-3.5 py-3 text-small font-medium ${
        tone === "danger"
          ? "border-danger-50 bg-danger-50 text-danger-500"
          : "border-success-50 bg-success-50 text-success-500"
      }`}
    >
      {children}
    </div>
  );
}
