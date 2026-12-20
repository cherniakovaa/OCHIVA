import { Feedback } from '../components/feedback/Notifications'
import { showApiFieldFeedback } from '../components/feedback/formValidation'
import ValidatedForm from '../components/feedback/ValidatedForm'
import { type ChangeEvent, type FormEvent, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { deleteCurrentAvatar, getMyOnboarding, saveMyOnboarding, uploadCurrentAvatar, type ApiOnboarding } from '../api/users'
import ochivaLogo from '../assets/ochiva-logo.png'
import UserAvatar from '../components/UserAvatar'
import { ABOUT_ME_MAX_LENGTH } from '../features/profile/aboutMe'
import { useAuthSession } from '../features/auth/AuthSession'

type StepId =
  | 'identity'
  | 'photo'
  | 'about'
  | 'purposes'
  | 'teamType'
  | 'teamSize'
  | 'workspaceName'
  | 'workspaceType'
  | 'workspaceDescription'

type Answers = {
  firstName: string
  lastName: string
  photo: File | null
  about: string
  purposes: string[]
  teamType: string
  teamSize: string
  workspaceName: string
  workspaceType: string
  workspaceDescription: string
}

type Step = {
  id: StepId
  section: string
  question: string
  help: string
}

const steps: Step[] = [
  {
    id: 'identity',
    section: 'YOUR DETAILS',
    question: 'What should we call you?',
    help: 'Add the name you’d like to use on your profile.',
  },
  {
    id: 'photo',
    section: 'YOUR PROFILE',
    question: 'Want to add a profile photo?',
    help: 'A photo makes it easier for your team to recognize you.',
  },
  {
    id: 'about',
    section: 'YOUR PROFILE',
    question: 'Want to tell us a little about yourself?',
    help: 'Share a bit about your role or interests.',
  },
  {
    id: 'purposes',
    section: 'YOUR GOALS',
    question: 'What do you want to use OCHIVA for?',
    help: 'Pick all that apply.',
  },
  {
    id: 'teamType',
    section: 'YOUR TEAM',
    question: 'What kind of team are you part of?',
    help: 'This helps us tailor your workspace to the way you work.',
  },
  {
    id: 'teamSize',
    section: 'YOUR TEAM',
    question: 'How big is your team?',
    help: 'Choose the closest team size.',
  },
  {
    id: 'workspaceName',
    section: 'YOUR WORKSPACE',
    question: 'What should we call your workspace?',
    help: 'Something like “OCHIVA Team” works great.',
  },
  {
    id: 'workspaceType',
    section: 'YOUR WORKSPACE',
    question: 'What kind of workspace is this?',
    help: 'Choose the option that fits best.',
  },
  {
    id: 'workspaceDescription',
    section: 'YOUR WORKSPACE',
    question: 'Want to add a short workspace description?',
    help: 'You can always add this later.',
  },
]

const purposes = [
  'Project management',
  'Task management',
  'Team collaboration',
  'Testing and bug tracking',
  'Team communication',
  'Meeting planning',
  'Student projects',
  'Other',
]

const teamTypes = [
  'Company',
  'Startup',
  'Project team',
  'Student team',
  'Freelancer',
  'Other',
]

const teamSizes = ['1', '2–5', '6–10', '11–25', '26+']
const workspaceTypes = ['Company', 'Startup', 'Team', 'Student project', 'Other']

const initialAnswers: Answers = {
  firstName: '',
  lastName: '',
  photo: null,
  about: '',
  purposes: [],
  teamType: '',
  teamSize: '',
  workspaceName: '',
  workspaceType: '',
  workspaceDescription: '',
}

function onboardingProfile(data: ApiOnboarding) {
  return {
    first_name: data.first_name,
    last_name: data.last_name,
    about_me: data.about_me,
    onboarding_purposes: data.purposes,
    avatar_url: data.avatar_url,
    onboarding_required: data.onboarding_required,
    onboarding_completed: data.onboarding_completed,
  }
}

export default function OnboardingPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const { session, updateUser } = useAuthSession()
  const token = session.status === 'authenticated' ? session.token : null
  const invitationWorkspaceId = (location.state as { workspaceId?: number } | null)?.workspaceId
  const [answers, setAnswers] = useState<Answers>(initialAnswers)
  const [stepIndex, setStepIndex] = useState(0)
  const [photoPreview, setPhotoPreview] = useState('')
  const [savedAvatarUrl, setSavedAvatarUrl] = useState<string | null>(null)
  const [avatarCacheVersion, setAvatarCacheVersion] = useState(0)
  const [removeSavedPhoto, setRemoveSavedPhoto] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')

  const currentStep = steps[stepIndex]
  const answered = hasAnswer(currentStep.id, answers, Boolean(savedAvatarUrl && !removeSavedPhoto))
  const isRequired = currentStep.id === 'identity' || currentStep.id === 'workspaceName'
  const isLastStep = stepIndex === steps.length - 1
  const progress = ((stepIndex + 1) / steps.length) * 100
  const actionLabel = isLastStep
    ? 'Finish'
    : isRequired || answered ? 'Next' : 'Skip'
  const canContinue = !isRequired || answered

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()

    getMyOnboarding(token, controller.signal).then((data) => {
      if (controller.signal.aborted) return
      if (!data.onboarding_required || data.onboarding_completed) {
        updateUser(token, onboardingProfile(data))
        navigate('/dashboard', {
          replace: true,
          state: invitationWorkspaceId ? { workspaceId: invitationWorkspaceId } : undefined,
        })
        return
      }
      setAnswers({
        firstName: data.first_name,
        lastName: data.last_name,
        photo: null,
        about: data.about_me ?? '',
        purposes: data.purposes,
        teamType: data.workspace.team_type ?? '',
        teamSize: data.workspace.team_size ?? '',
        workspaceName: data.workspace.name,
        workspaceType: data.workspace.workspace_type ?? '',
        workspaceDescription: data.workspace.description ?? '',
      })
      setSavedAvatarUrl(data.avatar_url)
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : 'Could not load your onboarding details.')
      }
    }).finally(() => {
      if (!controller.signal.aborted) setIsLoading(false)
    })

    return () => controller.abort()
  }, [invitationWorkspaceId, navigate, token, updateUser])

  useEffect(() => {
    if (!answers.photo) {
      setPhotoPreview('')
      return
    }

    const previewUrl = URL.createObjectURL(answers.photo)
    setPhotoPreview(previewUrl)
    return () => URL.revokeObjectURL(previewUrl)
  }, [answers.photo])

  function updateAnswer<Key extends keyof Answers>(key: Key, value: Answers[Key]) {
    setAnswers((current) => ({ ...current, [key]: value }))
  }

  function togglePurpose(purpose: string) {
    setAnswers((current) => ({
      ...current,
      purposes: current.purposes.includes(purpose)
        ? current.purposes.filter((item) => item !== purpose)
        : [...current.purposes, purpose],
    }))
  }

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    updateAnswer('photo', event.currentTarget.files?.[0] ?? null)
    setRemoveSavedPhoto(false)
  }

  async function handleContinue(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget
    event.preventDefault()
    if (!canContinue || isSaving) return

    if (!token) {
      setError('Your session has expired. Please sign in again to continue.')
      return
    }

    setError('')
    setIsSaving(true)
    try {
      if (answers.photo) {
        const updatedUser = await uploadCurrentAvatar(answers.photo, token)
        setSavedAvatarUrl(updatedUser.avatar_url ?? null)
        setAvatarCacheVersion((version) => version + 1)
        updateAnswer('photo', null)
      } else if (removeSavedPhoto) {
        const updatedUser = await deleteCurrentAvatar(token)
        setSavedAvatarUrl(updatedUser.avatar_url ?? null)
        setRemoveSavedPhoto(false)
      }

      const saved = await saveMyOnboarding({
        first_name: answers.firstName.trim(),
        last_name: answers.lastName.trim(),
        about_me: answers.about.trim() || null,
        purposes: answers.purposes,
        team_type: answers.teamType || null,
        team_size: answers.teamSize || null,
        workspace_name: answers.workspaceName.trim(),
        workspace_type: answers.workspaceType || null,
        workspace_description: answers.workspaceDescription.trim() || null,
        complete: isLastStep,
      }, token)

      setAnswers((current) => ({
        ...current,
        firstName: saved.first_name,
        lastName: saved.last_name,
        photo: null,
        about: saved.about_me ?? '',
        purposes: saved.purposes,
        teamType: saved.workspace.team_type ?? '',
        teamSize: saved.workspace.team_size ?? '',
        workspaceName: saved.workspace.name,
        workspaceType: saved.workspace.workspace_type ?? '',
        workspaceDescription: saved.workspace.description ?? '',
      }))
      setSavedAvatarUrl(saved.avatar_url)

      if (isLastStep) {
        if (!saved.onboarding_completed) throw new Error('Your details were saved, but onboarding could not be completed. Please try again.')
        if (localStorage.getItem('access_token') !== token) return
        updateUser(token, onboardingProfile(saved))
        navigate('/dashboard', {
          replace: true,
          state: {
            workspaceName: saved.workspace.name,
            ...(invitationWorkspaceId ? { workspaceId: invitationWorkspaceId } : {}),
          },
        })
      } else {
        setStepIndex((current) => current + 1)
      }
    } catch (reason) {
      if (!showApiFieldFeedback(form, reason)) {
        setError(reason instanceof Error ? reason.message : 'Could not save your onboarding details.')
      }
    } finally {
      setIsSaving(false)
    }
  }

  if (!token) return null

  return (
    <main className="auth-page onboarding-page">
      <div className="auth-page-top">
        <Link className="brand" to="/" aria-label="OCHIVA home">
          <img className="brand-image" src={ochivaLogo} alt="OCHIVA" />
        </Link>
      </div>

      {isLoading ? (
        <section className="auth-card onboarding-card" role="status">Loading your onboarding details...</section>
      ) : error && !answers.workspaceName ? (
        <section className="auth-card onboarding-card" aria-labelledby="onboarding-error-title">
          <span className="eyebrow">ACCOUNT SETUP</span>
          <h1 id="onboarding-error-title">Sign in to continue</h1>
          <p className="auth-error" role="alert">{error}</p>
          <p className="auth-switch"><Link to="/login">Go to login</Link></p>
        </section>
      ) : (
      <section className="auth-card onboarding-card" aria-labelledby="onboarding-question">
        <div className="onboarding-progress-labels">
          <span className="eyebrow">ACCOUNT SETUP</span>
          <span className="onboarding-step-count">{stepIndex + 1} / {steps.length}</span>
        </div>
        <div
          className="onboarding-progress"
          role="progressbar"
          aria-label="Account setup progress"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={stepIndex + 1}
        >
          <span style={{ width: `${progress}%` }} />
        </div>

        <span className="onboarding-section">{currentStep.section}</span>
        <h1 id="onboarding-question">{currentStep.question}</h1>
        <p className="auth-intro">{currentStep.help}</p>

        <ValidatedForm className="auth-form onboarding-form" onSubmit={handleContinue}>
          {currentStep.id === 'identity' && (
            <div className="onboarding-name-fields">
              <div className="onboarding-field">
                <label htmlFor="profile-first-name">First name</label>
                <input
                  id="profile-first-name"
                  name="first_name"
                  autoComplete="given-name"
                  value={answers.firstName}
                  onChange={(event) => updateAnswer('firstName', event.currentTarget.value)}
                  placeholder="Your first name"
                  required
                />
              </div>
              <div className="onboarding-field">
                <label htmlFor="profile-last-name">Last name</label>
                <input
                  id="profile-last-name"
                  name="last_name"
                  autoComplete="family-name"
                  value={answers.lastName}
                  onChange={(event) => updateAnswer('lastName', event.currentTarget.value)}
                  placeholder="Your last name"
                  required
                />
              </div>
            </div>
          )}

          {currentStep.id === 'photo' && (
            <div className="onboarding-photo-field">
              {photoPreview ? (
                <img className="onboarding-avatar-preview" src={photoPreview} alt="Profile photo preview" />
              ) : savedAvatarUrl && !removeSavedPhoto ? (
                <UserAvatar className="onboarding-avatar-preview" avatarUrl={savedAvatarUrl} cacheKey={`${savedAvatarUrl}:${avatarCacheVersion}`} initials="O" alt="Current profile photo" />
              ) : (
                <span className="onboarding-avatar-placeholder" aria-hidden="true">O</span>
              )}
              <label className="button button-outline onboarding-upload">
                Choose a photo
                <input name="file" type="file" accept="image/*" onChange={handlePhotoChange} />
              </label>
              {(answers.photo || (savedAvatarUrl && !removeSavedPhoto)) && (
                <button className="onboarding-clear-photo" type="button" onClick={() => {
                  updateAnswer('photo', null)
                  setRemoveSavedPhoto(Boolean(savedAvatarUrl))
                }}>
                  Remove photo
                </button>
              )}
            </div>
          )}

          {currentStep.id === 'about' && (
            <div className="onboarding-field">
              <label htmlFor="profile-about">About you</label>
              <textarea
                id="profile-about"
                name="about_me"
                rows={5}
                maxLength={ABOUT_ME_MAX_LENGTH}
                value={answers.about}
                onChange={(event) => updateAnswer('about', event.currentTarget.value)}
                placeholder="A few words about you..."
              />
              <span className="onboarding-character-count">{answers.about.length} / {ABOUT_ME_MAX_LENGTH}</span>
            </div>
          )}

          {currentStep.id === 'purposes' && (
            <div className="onboarding-options onboarding-options-multiple" data-field="purposes" tabIndex={-1}>
              {purposes.map((purpose) => (
                <button
                  className={`onboarding-option${answers.purposes.includes(purpose) ? ' is-selected' : ''}`}
                  key={purpose}
                  type="button"
                  aria-pressed={answers.purposes.includes(purpose)}
                  onClick={() => togglePurpose(purpose)}
                >
                  <span className="onboarding-option-mark" aria-hidden="true">
                    {answers.purposes.includes(purpose) ? '✓' : '+'}
                  </span>
                  {purpose}
                </button>
              ))}
            </div>
          )}

          {currentStep.id === 'teamType' && (
            <div className="onboarding-options" data-field="team_type" tabIndex={-1}>
              {teamTypes.map((teamType) => (
                <ChoiceButton
                  key={teamType}
                  label={teamType}
                  selected={answers.teamType === teamType}
                  onClick={() => updateAnswer('teamType', teamType)}
                />
              ))}
            </div>
          )}

          {currentStep.id === 'teamSize' && (
            <div className="onboarding-options onboarding-options-compact" data-field="team_size" tabIndex={-1}>
              {teamSizes.map((teamSize) => (
                <ChoiceButton
                  key={teamSize}
                  label={teamSize}
                  selected={answers.teamSize === teamSize}
                  onClick={() => updateAnswer('teamSize', teamSize)}
                />
              ))}
            </div>
          )}

          {currentStep.id === 'workspaceName' && (
            <div className="onboarding-field">
              <label htmlFor="workspace-name">Workspace name</label>
              <input
                id="workspace-name"
                name="workspace_name"
                value={answers.workspaceName}
                onChange={(event) => updateAnswer('workspaceName', event.currentTarget.value)}
                placeholder="For example, OCHIVA Team"
                required
              />
            </div>
          )}

          {currentStep.id === 'workspaceType' && (
            <div className="onboarding-options" data-field="workspace_type" tabIndex={-1}>
              {workspaceTypes.map((workspaceType) => (
                <ChoiceButton
                  key={workspaceType}
                  label={workspaceType}
                  selected={answers.workspaceType === workspaceType}
                  onClick={() => updateAnswer('workspaceType', workspaceType)}
                />
              ))}
            </div>
          )}

          {currentStep.id === 'workspaceDescription' && (
            <div className="onboarding-field">
              <label htmlFor="workspace-description">Description</label>
              <textarea
                id="workspace-description"
                name="workspace_description"
                rows={4}
                maxLength={300}
                value={answers.workspaceDescription}
                onChange={(event) => updateAnswer('workspaceDescription', event.currentTarget.value)}
                placeholder="What will your workspace be used for?"
              />
              <span className="onboarding-character-count">{answers.workspaceDescription.length} / 300</span>
            </div>
          )}

          {error && <Feedback>{error}</Feedback>}
          <div className="onboarding-actions">
            {stepIndex > 0 && (
              <button className="button button-outline onboarding-back" type="button" onClick={() => setStepIndex((current) => current - 1)}>
                Back
              </button>
            )}
            <button className="button button-primary onboarding-next" type="submit" disabled={!canContinue || isSaving}>
              {isSaving ? 'Saving...' : actionLabel}
            </button>
          </div>
        </ValidatedForm>
      </section>
      )}
    </main>
  )
}

function ChoiceButton({ label, selected, onClick }: { label: string; selected: boolean; onClick: () => void }) {
  return (
    <button
      className={`onboarding-option${selected ? ' is-selected' : ''}`}
      type="button"
      aria-pressed={selected}
      onClick={onClick}
    >
      <span className="onboarding-option-mark" aria-hidden="true">{selected ? '✓' : '+'}</span>
      {label}
    </button>
  )
}

function hasAnswer(stepId: StepId, answers: Answers, persistedPhoto = false) {
  switch (stepId) {
    case 'identity':
      return Boolean(answers.firstName.trim() && answers.lastName.trim())
    case 'photo':
      return Boolean(answers.photo || persistedPhoto)
    case 'about':
      return Boolean(answers.about.trim())
    case 'purposes':
      return answers.purposes.length > 0
    case 'teamType':
      return Boolean(answers.teamType)
    case 'teamSize':
      return Boolean(answers.teamSize)
    case 'workspaceName':
      return Boolean(answers.workspaceName.trim())
    case 'workspaceType':
      return Boolean(answers.workspaceType)
    case 'workspaceDescription':
      return Boolean(answers.workspaceDescription.trim())
  }
}
