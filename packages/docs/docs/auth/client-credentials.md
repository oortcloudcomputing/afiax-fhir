---
sidebar_position: 3
tags: [auth]
---

import BrowserOnlyTabs from '@site/src/components/BrowserOnlyTabs';
import TabItem from '@theme/TabItem';

# Client Credentials

The Afiax API uses standard OAuth2/OpenID authentication. The "Client Credentials Flow" is recommended for machine-to-machine access.

## Obtaining Credentials

To get an ID and secret for development, [create a free project](/docs/tutorials/register). They're shown on **My account**, and you can skip to [Connecting to the service](#connecting-to-the-service).

If you administer a production project, create a [ClientApplication](https://app.afiax.africa/ClientApplication) if one does not already exist. You can create a new ClientApplication on the [Project Admin page](https://app.afiax.africa/admin/clients).

For this example you will need the `ID` and `Secret`.

## Connecting to the service

Execute an HTTP POST request to the OAuth2 Token endpoint:

<BrowserOnlyTabs groupId="language">
  <TabItem value="curl" label="cURL">

```curl
curl -X POST https://fhir.uat.afiax.africa/oauth2/token \
    -H "Content-Type: application/x-www-form-urlencoded" \
    -d "grant_type=client_credentials&client_id=$MY_CLIENT_ID&client_secret=$MY_CLIENT_SECRET"
```

  </TabItem>

  <TabItem value="python" label="Python">

```py
def get_auth_token(url, client_id, client_secret):

  # Encode the client ID and client secret
  headers = {
      "Content-Type": "application/x-www-form-urlencoded"
  }
  body = {
      "grant_type": "client_credentials",
      "client_id": client_id,
      "client_secret": client_secret
  }

  response = requests.post(url, data=body, headers=headers)
  return response.json()['access_token']
```

  </TabItem>
</BrowserOnlyTabs>

**Note:** This URL is for free projects. For production, use `https://fhir.afiax.africa/oauth2/token`.

On success, the response will be a JSON object with the following properties:

```json
{
  "token_type": "Bearer",
  "access_token": "<YOUR_AUTH_TOKEN>",
  "expires_in": 3600
}
```

The value of "access_token" can then be used in future requests for authentication.

Alternatively, you can initiate the process in the Afiax Client by using the [`startClientLogin`](/docs/sdk/core.medplumclient.startclientlogin) convenience method.

For more details about OAuth2 Client Credentials Flow:

- https://datatracker.ietf.org/doc/html/rfc6749#section-4.4
- https://oauth.net/2/grant-types/client-credentials/
- https://auth0.com/docs/flows/client-credentials-flow
