# Ask Erwin — Glossary

Owner: Rhema Nigeria

Purpose: Define the terms used in Ask Erwin specifications so that Project
access, permissions, and document status mean the same thing to everyone.

Status: Draft

## Request

A message typed by a user into Ask Erwin. A request may be a question, a
command, a statement, or a request to draft or change a document. The
user-facing word is Request, not Question, because most requests are not
questions.

## Response

A reply from Ask Erwin to a request. A response may be an answer, a
clarification, a refusal, or a draft-for-approval card. The user-facing
word is Response, not Answer, because not every response answers a
question.

## Prompt

The full input constructed from a request — including retrieved,
access-filtered context, project instructions, and persona — that is sent
to the model. The prompt is a technical term for specifications and logs.
It is never shown to the user as-is.

## Conversation

A collection of Requests and Responses on the same page, in order. A
conversation belongs to one user and, optionally, one project. Conversations
last indefinitely; there is no automatic expiry. A user may delete or export
their own conversations. A conversation can span multiple sessions.

## Conversation Group

A collection of Conversations, grouped by the user for organisation.
A Conversation Group is only an organiser: it carries no scope, pinned
documents, instructions, or access rules. It is distinct from a Project,
which is a scoped knowledge base. A Conversation may belong to one
Conversation Group and one Project.

## Task

An item of pending work waiting on a named person, shown in the Tasks
queue. A task may be an approval awaiting decision, a follow-up to
complete, a document due for review, or an assignment to make. Drafts
awaiting approval are one type of task, not a separate queue.

## Project

A named, user-created container for work. A project groups conversations
and carries a scope, pinned documents, a default persona, and custom
instructions. A project is a working view over the corpus, not a separate
store of truth. Documents inside a project remain governed by their own
access rules.

## Scope

The set of documents Ask Erwin may use when answering inside a project.
The scope is defined by pinned documents plus any documents the project
owner chooses to include by workstream or classification. Documents
outside the scope are not retrieved, even if the user could read them
elsewhere. The scope never widens access: a document the user cannot read
is excluded from answers regardless of scope.

## Pinned Document

A document explicitly added to a project's scope by its owner. Pinned
documents are the primary sources for answers inside that project and are
shown first in the context panel.

## Access Class

A classification attached to a document in its frontmatter that determines
who may read, write, or approve it. Access classes are enforced by the
repository service and CASL rules, not by folder location.

## Role

An organisational capability assigned to a user, such as PMO, workstream
lead, or contributor. Roles are mapped from a Google email address in the
database (ARCH-007). A role grants permissions; it does not by itself
grant access to a specific document.

## Workstream Membership

Membership of one of the nine Vision 2040 workstreams. Membership
influences which documents and projects a user typically works with, and
is recorded separately from role.

## Persona

One of the five Ask Erwin personas — Knowledge, Programme, Strategy,
Governance, or Executive Assistant — behind a single conversational
interface. The platform detects intent and routes to a persona
automatically, including mid-conversation.

## Draft Document

A document that exists but is not yet authoritative. Drafts are flagged
in answers and never presented as approved guidance.

## Authoritative Document

A document that has passed its required approval chain and is committed
as the current source of truth for its subject.

## Superseded Document

A document replaced by a newer authoritative version. Superseded
documents remain available for history, but answers must warn that they
are no longer current.
