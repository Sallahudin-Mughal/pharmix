import Swal from "sweetalert2";

export function success(titleText: string) {
  void Swal.fire({
    toast: true,
    position: "top-end",
    icon: "success",
    iconColor: "var(--success-accent)",
    titleText,
    showConfirmButton: false,
    showCloseButton: true,
    timer: 3000,
    timerProgressBar: true,
  });
}

async function confirmDanger(titleText: string, text: string, confirmButtonText: string) {
  const result = await Swal.fire({
    icon: "warning",
    iconColor: "var(--warning-accent)",
    titleText,
    text,
    showCancelButton: true,
    confirmButtonText,
    confirmButtonColor: "var(--danger-500)",
    focusCancel: true,
  });
  return result.isConfirmed;
}

export function confirmArchive(name: string) {
  return confirmDanger("Archive supplier?", name, "Archive");
}

export function confirmMedicineDeletion(name: string) {
  return confirmDanger("Delete medicine?", `${name} will be removed from your catalog.`, "Delete");
}
