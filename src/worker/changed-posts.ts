// Orca lets a plugin post 200 times in 10 seconds, and drops the rest. A burst of stored changes
// would use that up and lose the last post, leaving the panel behind. So after a post, the next
// ones wait `gap` ms and only the newest revision goes out.
export type ChangedPosts = { push(revision: number): void; flush(): void }

export function coalescePosts(post: (revision: number) => void, gap = 100): ChangedPosts {
  let newest: number | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  const send = (revision: number): void => {
    post(revision)
    timer = setTimeout(release, gap)
  }
  function release(): void {
    timer = undefined
    if (newest !== undefined) {
      const revision = newest
      newest = undefined
      send(revision)
    }
  }

  return {
    push(revision) {
      if (timer === undefined) {
        send(revision)
      } else {
        newest = revision
      }
    },
    // Posts what is waiting now, and stops the timer.
    flush() {
      clearTimeout(timer)
      timer = undefined
      if (newest !== undefined) {
        post(newest)
        newest = undefined
      }
    }
  }
}
