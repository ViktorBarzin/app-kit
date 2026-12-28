import { TrashIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { toast } from "sonner";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogMedia,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "../components/ui/alert-dialog.js";
import { Button } from "../components/ui/button.js";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
} from "../components/ui/card.js";
import { FieldGroup } from "../components/ui/field.js";
import { Spinner } from "../components/ui/spinner.js";
import { cn } from "../lib/utils.js";
import { PageHeader } from "../shell/page-header.js";
import { PHONE_TARGET, reason } from "./tap.js";

/**
 * The settings page: a form of SettingsSections with one Save button. Save
 * passes the form's FormData to `onSave`; a resolved promise shows the
 * `savedMessage` toast and a rejected one the `errorMessage` toast with the
 * error's message. The toasts need a Toaster, which AppShell renders.
 * Put a DeleteArea in `deleteArea`, outside the form.
 */
export function SettingsPage({
	title = "Settings",
	description,
	onSave,
	saveLabel = "Save changes",
	savedMessage = "Settings saved",
	errorMessage = "Could not save the settings",
	deleteArea,
	children,
}: {
	title?: ReactNode;
	description?: ReactNode;
	onSave: (data: FormData) => Promise<unknown>;
	saveLabel?: ReactNode;
	savedMessage?: ReactNode;
	errorMessage?: ReactNode;
	deleteArea?: ReactNode;
	children: ReactNode;
}) {
	const [saving, setSaving] = useState(false);

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (saving) return;
		setSaving(true);
		try {
			await onSave(new FormData(event.currentTarget));
			toast.success(savedMessage);
		} catch (error) {
			toast.error(errorMessage, { description: reason(error) });
		} finally {
			setSaving(false);
		}
	}

	return (
		<div
			data-slot="settings-page"
			className="mx-auto flex w-full max-w-3xl flex-col"
		>
			<PageHeader title={title} description={description} />
			<div className="flex flex-col gap-6 p-4 md:p-6">
				<form onSubmit={submit} className="flex flex-col gap-6">
					{children}
					<div className="flex justify-end">
						<Button
							type="submit"
							disabled={saving}
							className={cn("max-md:w-full", PHONE_TARGET)}
						>
							{saving ? <Spinner /> : null}
							{saveLabel}
						</Button>
					</div>
				</form>
				{deleteArea}
			</div>
		</div>
	);
}

/** A group of settings in a card with a heading. Put Field components in it. */
export function SettingsSection({
	title,
	description,
	children,
}: {
	title: ReactNode;
	description?: ReactNode;
	children: ReactNode;
}) {
	return (
		<Card data-slot="settings-section">
			<CardHeader>
				<h2 className="font-heading text-base leading-snug font-medium">
					{title}
				</h2>
				{description ? <CardDescription>{description}</CardDescription> : null}
			</CardHeader>
			<CardContent>
				<FieldGroup>{children}</FieldGroup>
			</CardContent>
		</Card>
	);
}

/**
 * A card with a destructive button that asks for confirmation in an alert
 * dialog. The dialog closes when `onDelete` resolves; when it rejects, the
 * dialog stays open and shows `errorMessage` with the error's message.
 */
export function DeleteArea({
	title,
	description,
	label = "Delete",
	confirmTitle = "Are you sure?",
	confirmText = "This cannot be undone.",
	confirmLabel = "Delete",
	cancelLabel = "Cancel",
	errorMessage = "Could not delete",
	onDelete,
}: {
	title: ReactNode;
	description?: ReactNode;
	/** The button on the card. */
	label?: ReactNode;
	confirmTitle?: ReactNode;
	confirmText?: ReactNode;
	/** The dialog's delete button. */
	confirmLabel?: ReactNode;
	cancelLabel?: ReactNode;
	errorMessage?: ReactNode;
	/** May return a promise; the dialog waits for it. */
	onDelete: () => unknown;
}) {
	const [open, setOpen] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const [failure, setFailure] = useState<{ why?: string } | null>(null);

	async function confirm() {
		setDeleting(true);
		setFailure(null);
		try {
			await onDelete();
			setOpen(false);
		} catch (error) {
			setFailure({ why: reason(error) });
		} finally {
			setDeleting(false);
		}
	}

	return (
		<Card data-slot="delete-area">
			<CardHeader>
				<h2 className="font-heading text-base leading-snug font-medium">
					{title}
				</h2>
				{description ? <CardDescription>{description}</CardDescription> : null}
			</CardHeader>
			<CardFooter className="border-t">
				<AlertDialog
					open={open}
					onOpenChange={(next) => {
						if (deleting) return;
						setOpen(next);
						if (next) setFailure(null);
					}}
				>
					<AlertDialogTrigger
						render={
							<Button
								variant="destructive"
								className={cn("max-md:w-full", PHONE_TARGET)}
							/>
						}
					>
						<TrashIcon aria-hidden="true" />
						{label}
					</AlertDialogTrigger>
					<AlertDialogContent>
						<AlertDialogHeader>
							<AlertDialogMedia>
								<TrashIcon aria-hidden="true" />
							</AlertDialogMedia>
							<AlertDialogTitle>{confirmTitle}</AlertDialogTitle>
							<AlertDialogDescription>{confirmText}</AlertDialogDescription>
						</AlertDialogHeader>
						{failure ? (
							<p role="alert" className="text-sm text-destructive">
								{errorMessage}
								{failure.why ? `: ${failure.why}` : null}
							</p>
						) : null}
						<AlertDialogFooter>
							<AlertDialogCancel disabled={deleting} className={PHONE_TARGET}>
								{cancelLabel}
							</AlertDialogCancel>
							<AlertDialogAction
								variant="destructive"
								disabled={deleting}
								onClick={confirm}
								className={PHONE_TARGET}
							>
								{deleting ? <Spinner /> : null}
								{confirmLabel}
							</AlertDialogAction>
						</AlertDialogFooter>
					</AlertDialogContent>
				</AlertDialog>
			</CardFooter>
		</Card>
	);
}
