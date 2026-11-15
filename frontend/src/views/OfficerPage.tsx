import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { isRepresentativeOnly } from '../lib/types'

export default function OfficerPage() {
  const { profile, roles } = useAuth()
  return <Navigate to={isRepresentativeOnly(profile, roles) ? '/scan' : '/events'} replace />
}