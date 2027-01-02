import { ClockIcon, FileQuestionIcon, LogInIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { Button, buttonVariants } from "../components/ui/button.js";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "../components/ui/card.js";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "../components/ui/empty.js";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "../components/ui/field.js";
import { Spinner } from "../components/ui/spinner.js";
import { Textarea } from "../components/ui/textarea.js";
import { cn } from "../lib/utils.js";
import type { LinkComponent } from "../shell/nav.js";
import { reason } from "./tap.js";

/*
 * Links styled as buttons take buttonVariants on the anchor itself: Base UI's
 * Button with `render={<a />}` gives the anchor role="button", which hides it
 * from people looking for links.
 *
 * Sign-in and sign-out are server routes that set or clear the session, so
 * their links are plain anchors that load a new document, not the app's
 * router link.
 */

/**
 * The frame of the pages a person sees before they are in the app, after
 * shadcn's login-03 block. These pages sit outside AppShell, so the frame
 * carries `data-app-root` for the theme's iOS fix.
 */
function AuthLayout({
	appName,
	logo,
	children,
}: {
	appName: ReactNode;
	logo?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div
			data-app-root=""
			data-slot="auth-layout"
			className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted p-6 md:p-10"
		>
			<div className="flex w-full max-w-sm flex-col gap-6">
				<div className="flex items-center gap-2 self-center font-medium">
					{logo}
					<span>{appName}</span>
				</div>
				{children}
			</div>
		</div>
	);
}

type SignIn =
	| { signInHref: string; onSignIn?: never }
	| { onSignIn: () => void; signInHref?: never };

/** The sign-in landing: the app's name, a line about it and one Sign in button. */
export function SignInPage({
	appName,
	logo,
	title = "Welcome",
	description = "Sign in to continue.",
	signInLabel = "Sign in",
	footer,
	...action
}: {
	appName: ReactNode;
	logo?: ReactNode;
	title?: ReactNode;
	description?: ReactNode;
	signInLabel?: ReactNode;
	/** Below the card, for example the terms. */
	footer?: ReactNode;
} & SignIn) {
	const className = "w-full";
	const content = (
		<>
			<LogInIcon aria-hidden="true" />
			{signInLabel}
		</>
	);
	return (
		<AuthLayout appName={appName} logo={logo}>
			<Card>
				<CardHeader className="text-center">
					{/* CardTitle is an h2 (library.titles-are-headings); aria-level makes it the page's one h1. */}
					<CardTitle className="text-xl" aria-level={1}>
						{title}
					</CardTitle>
					<CardDescription>{description}</CardDescription>
				</CardHeader>
				<CardContent>
					{action.signInHref !== undefined ? (
						<a
							href={action.signInHref}
							className={cn(buttonVariants(), className)}
						>
							{content}
						</a>
					) : (
						<Button className={className} onClick={action.onSignIn}>
							{content}
						</Button>
					)}
				</CardContent>
			</Card>
			{footer ? (
				<FieldDescription className="px-6 text-center">
					{footer}
				</FieldDescription>
			) : null}
		</AuthLayout>
	);
}

function SignOutButton({
	href,
	label,
}: {
	href: string | undefined;
	label: ReactNode;
}) {
	if (href === undefined) return null;
	return (
		<a
			href={href}
			className={cn(buttonVariants({ variant: "outline" }), "w-full")}
		>
			{label}
		</a>
	);
}

/**
 * The request-access page for a signed-in person with no access: a note
 * for the admin and a button that calls `onRequest(note)`. When the promise
 * rejects, the page shows `errorMessage` with the error's message; on
 * success the app moves on, for example to WaitingPage.
 */
export function RequestAccessPage({
	appName,
	logo,
	email,
	title = "Request access",
	text,
	noteLabel = "Note for the admin",
	notePlaceholder = "What do you need access for?",
	noteHint = "Optional. An admin reviews every request.",
	submitLabel = "Request access",
	errorMessage = "Could not send the request",
	signOutHref,
	signOutLabel = "Sign out",
	onRequest,
}: {
	appName: ReactNode;
	logo?: ReactNode;
	/** The signed-in account, named in the default text. */
	email?: string;
	title?: ReactNode;
	text?: ReactNode;
	noteLabel?: ReactNode;
	notePlaceholder?: string;
	noteHint?: ReactNode;
	submitLabel?: ReactNode;
	errorMessage?: ReactNode;
	signOutHref?: string;
	signOutLabel?: ReactNode;
	onRequest: (note: string) => Promise<unknown>;
}) {
	const noteId = useId();
	const [sending, setSending] = useState(false);
	const [failure, setFailure] = useState<{ why?: string } | null>(null);

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (sending) return;
		setSending(true);
		setFailure(null);
		try {
			const note = new FormData(event.currentTarget).get("note");
			await onRequest(typeof note === "string" ? note.trim() : "");
		} catch (error) {
			setFailure({ why: reason(error) });
		} finally {
			setSending(false);
		}
	}

	return (
		<AuthLayout appName={appName} logo={logo}>
			<Card>
				<CardHeader className="text-center">
					{/* CardTitle is an h2 (library.titles-are-headings); aria-level makes it the page's one h1. */}
					<CardTitle className="text-xl" aria-level={1}>
						{title}
					</CardTitle>
					<CardDescription>
						{text ??
							(email ? (
								<>
									You are signed in as {email} but have no access to {appName}{" "}
									yet.
								</>
							) : (
								<>You have no access to {appName} yet.</>
							))}
					</CardDescription>
				</CardHeader>
				<CardContent>
					<form onSubmit={submit}>
						<FieldGroup>
							<Field>
								<FieldLabel htmlFor={noteId}>{noteLabel}</FieldLabel>
								<Textarea
									id={noteId}
									name="note"
									rows={4}
									placeholder={notePlaceholder}
								/>
								<FieldDescription>{noteHint}</FieldDescription>
							</Field>
							{failure ? (
								<p role="alert" className="text-sm text-destructive">
									{errorMessage}
									{failure.why ? `: ${failure.why}` : null}
								</p>
							) : null}
							<Field>
								<Button type="submit" disabled={sending}>
									{sending ? <Spinner /> : null}
									{submitLabel}
								</Button>
								<SignOutButton href={signOutHref} label={signOutLabel} />
							</Field>
						</FieldGroup>
					</form>
				</CardContent>
			</Card>
		</AuthLayout>
	);
}

/** "27 December 2026", in UTC so the server and the browser print the same. */
const utcDate = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "long",
	year: "numeric",
	timeZone: "UTC",
});

/** The page a person sees while their access request waits for an admin. */
export function WaitingPage({
	appName,
	logo,
	requestedAt,
	formatDate = (date) => utcDate.format(date),
	title = "Waiting for approval",
	text,
	action,
	signOutHref,
	signOutLabel = "Sign out",
}: {
	appName: ReactNode;
	logo?: ReactNode;
	requestedAt?: Date;
	/** Formats `requestedAt`; the default prints the UTC date in English. */
	formatDate?: (date: Date) => string;
	title?: ReactNode;
	text?: ReactNode;
	/** Above the sign-out button, for example a "Check again" button. */
	action?: ReactNode;
	signOutHref?: string;
	signOutLabel?: ReactNode;
}) {
	return (
		<AuthLayout appName={appName} logo={logo}>
			<Card>
				<CardContent>
					<Empty className="p-6 md:p-6">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<ClockIcon aria-hidden="true" />
							</EmptyMedia>
							<EmptyTitle aria-level={1}>{title}</EmptyTitle>
							<EmptyDescription>
								{text ??
									(requestedAt
										? `Your request was sent on ${formatDate(requestedAt)}. An admin will review it.`
										: "Your request was sent. An admin will review it.")}
							</EmptyDescription>
						</EmptyHeader>
						{action || signOutHref !== undefined ? (
							<EmptyContent>
								{action}
								<SignOutButton href={signOutHref} label={signOutLabel} />
							</EmptyContent>
						) : null}
					</Empty>
				</CardContent>
			</Card>
		</AuthLayout>
	);
}

/**
 * An empty state, the stock Empty component with a dashed border: an icon,
 * a title, a line of text and an action. Give the action's buttons the
 * class `max-md:min-h-11` for 44px targets on phones.
 */
export function EmptyState({
	icon,
	title,
	text,
	action,
	className,
}: {
	icon?: ReactNode;
	title: ReactNode;
	text?: ReactNode;
	action?: ReactNode;
	className?: string;
}) {
	return (
		<Empty className={cn("border border-dashed", className)}>
			<EmptyHeader>
				{icon ? <EmptyMedia variant="icon">{icon}</EmptyMedia> : null}
				<EmptyTitle>{title}</EmptyTitle>
				{text ? <EmptyDescription>{text}</EmptyDescription> : null}
			</EmptyHeader>
			{action ? (
				<EmptyContent className="flex-row flex-wrap justify-center gap-2">
					{action}
				</EmptyContent>
			) : null}
		</Empty>
	);
}

/** The not-found page, with a link home through the app's router link. */
export function NotFound({
	LinkComponent,
	title = "Page not found",
	text = "The page you are looking for does not exist or has moved.",
	homeTo = "/",
	homeLabel = "Go home",
}: {
	LinkComponent: LinkComponent;
	title?: ReactNode;
	text?: ReactNode;
	homeTo?: string;
	homeLabel?: ReactNode;
}) {
	return (
		<div
			data-slot="not-found"
			className="flex min-h-[60svh] flex-1 items-center justify-center p-6"
		>
			<Empty>
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<FileQuestionIcon aria-hidden="true" />
					</EmptyMedia>
					<EmptyTitle aria-level={1}>{title}</EmptyTitle>
					<EmptyDescription>{text}</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					<LinkComponent to={homeTo} className={buttonVariants()}>
						{homeLabel}
					</LinkComponent>
				</EmptyContent>
			</Empty>
		</div>
	);
}
