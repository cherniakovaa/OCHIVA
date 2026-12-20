import { useEffect, useState } from 'react'
import { apiWebSocketUrl } from '../api/client'

export default function useTaskCommentActivity(taskPath: string) {
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    let socket: WebSocket | undefined
    let retry: number | undefined
    let refresh: number | undefined
    let delay = 1000

    function connect() {
      const token = localStorage.getItem('access_token')
      if (!token || !active) return
      const connection = new WebSocket(apiWebSocketUrl(taskPath + '/comments/live'))
      socket = connection
      connection.onopen = () => connection.send(token)
      connection.onmessage = ({ data }) => {
        if (!active || (data !== 'ready' && data !== 'comments_changed')) return
        if (data === 'ready') delay = 1000
        if (refresh == null) {
          refresh = window.setTimeout(() => {
            refresh = undefined
            setRevision((value) => value + 1)
          }, 100)
        }
      }
      connection.onclose = ({ code }) => {
        if (!active || code === 1008) return
        retry = window.setTimeout(connect, delay)
        delay = Math.min(delay * 2, 15000)
      }
    }

    connect()
    return () => {
      active = false
      window.clearTimeout(retry)
      window.clearTimeout(refresh)
      socket?.close()
    }
  }, [taskPath])

  return revision
}
