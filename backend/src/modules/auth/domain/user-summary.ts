/** Read model of a user for pickers: no hash or service fields. */
export interface UserSummary {
    id: string;
    login: string;
    /** The login for a user without a name in the profile. */
    fullName: string;
}
