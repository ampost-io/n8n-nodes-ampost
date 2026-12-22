# Changelog

## Unreleased

- The node description and the package keywords name LinkedIn. No change to the nodes' operations.

## 0.2.3

- LinkedIn is live on Ampost (personal profiles, not Company Pages): the README and package description name it.
  No change to the nodes' operations.

## 0.2.2

- Post **Delete** is now named **Discard** (Discard an unpublished post), after the API's
  `posts_discard`. Saved workflows keep working: the stored operation value is still `delete`.
- The node description names Threads instead of LinkedIn, which is not live on Ampost yet.

## 0.2.1

- TikTok is live on Ampost: the README and node texts no longer call it coming soon. New template:
  recover failed posts.

## 0.2.0

- Every per-platform option of the API now has its own field under **Platform Options**, so none
  needs the JSON input mode: Instagram user tags, Discord embeds and polls, and a per-platform
  thread on X, Bluesky and Threads.
- **Thread** under Additional Fields: follow-up posts (text and media) published as replies after
  the post.

## 0.1.1

- Released through npm staged publishing with trusted publishing (no change to the nodes).

## 0.1.0

First release.

- **Ampost** node: Post (Create, Validate, Get, Get Many, Publish, Retry, Delete), Account (Get, Get
  Many), Media (Upload from binary data), Platform Set (Get Many), Queue (Get Slots), Analytics (Get
  Post Metrics, Get Overview). Lists of platform sets, platforms and accounts, per-platform options,
  and use as an AI Agent tool.
- **Ampost Trigger** node: creates and deletes its Ampost webhook and checks each event's signature.
- **Ampost API** credential (API key).
- Seven workflow templates in `templates/`.
