import React from 'react';
import {registerRootComponent} from 'expo';
import {Pressable, Text, View} from 'react-native';

class LaunchBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return <View style={{ flex: 1, backgroundColor: '#090a0e', padding: 36, gap: 18, justifyContent: 'center' }}>
      <Text style={{ color: '#f5f5f6', fontSize: 25 }}>Flixify başlatılamadı.</Text>
      <Pressable hasTVPreferredFocus onPress={() => this.setState({ failed: false })}>
        <Text style={{ color: '#f5f5f6', fontSize: 18 }}>Tekrar dene</Text>
      </Pressable>
    </View>;
  }
}

function AppContent() {
  const App = require('./src/App').default;
  return <App />;
}

function Root() {
  return <LaunchBoundary><AppContent /></LaunchBoundary>;
}

registerRootComponent(Root);
